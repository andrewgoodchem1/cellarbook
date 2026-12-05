import { includedCountEntries } from "@/lib/cellar-count-range";
import { countLocationApplies, setCountLocationQuantity } from "@/lib/cellar-count-locations";
import { parForSite, suggestedOrderQuantity, type Product, type StockCount, type Supplier } from "@/lib/cellar-data";

export function countAreas(count: StockCount) {
  return count.locations ?? [{ id: "total", name: "Pub total", quantities: count.quantities }];
}

export function areaChecked(count: StockCount, productId: string, areaId: string): boolean {
  // Old completed reports remain historical facts, not newly invented check events.
  if (!count.progress && count.status === "Complete") return true;
  return count.progress?.[areaId]?.includes(productId) ?? false;
}

export function productChecked(count: StockCount, productId: string): boolean {
  return countAreas(count).filter((area) => countLocationApplies(count, productId, area.id)).every((area) => areaChecked(count, productId, area.id));
}

export function uncheckedCountCells(count: StockCount) {
  return countAreas(count).flatMap((area) => includedCountEntries(count).filter(([id]) => countLocationApplies(count, id, area.id) && !areaChecked(count, id, area.id)).map(([productId]) => ({ productId, areaId: area.id, areaName: area.name })));
}

export function markCountChecked(count: StockCount, areaId: string, productId: string, checked: boolean): StockCount {
  if (!countLocationApplies(count, productId, areaId) || count.status !== "In progress" || count.excludedProductIds?.includes(productId) || !Object.hasOwn(count.quantities, productId) || !countAreas(count).some((area) => area.id === areaId)) return count;
  const ids = new Set(count.progress?.[areaId] ?? []);
  if (checked) ids.add(productId); else ids.delete(productId);
  return { ...count, progress: { ...count.progress, [areaId]: [...ids] }, completionReview: undefined };
}

export function recordCountQuantity(count: StockCount, areaId: string, productId: string, quantity: number, checked = true): StockCount {
  const next = setCountLocationQuantity(count, areaId, productId, quantity);
  return next === count ? count : markCountChecked(next, areaId, productId, checked);
}

export function validCountProgress(count: StockCount, previous?: StockCount): boolean {
  if (count.progress === undefined) return previous?.progress === undefined;
  if (!count.progress || typeof count.progress !== "object" || Array.isArray(count.progress)) return false;
  const areas = new Set(countAreas(count).map((area) => area.id));
  return Object.entries(count.progress).every(([areaId, ids]) => areas.has(areaId) && Array.isArray(ids)
    && new Set(ids).size === ids.length && ids.every((id) => typeof id === "string" && Object.hasOwn(count.quantities, id) && countLocationApplies(count, id, areaId)));
}

/** Review is tied to exact quantities, expected stock, areas, checks and exclusions. */
export function countReviewKey(count: StockCount): string {
  const values = (value: Record<string, number>) => Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([count.id, count.siteId, values(count.quantities), values(count.expected),
    countAreas(count).map((area) => [area.id, values(area.quantities), [...(count.progress?.[area.id] ?? [])].sort()]),
    [...(count.excludedProductIds ?? [])].sort(), count.unlistedItems ?? [], ...(count.cellarOnlyProductIds === undefined ? [] : [count.cellarAreaId, count.cellarOnlyProductIds])]);
}

export function largeCountDifferences(count: StockCount) {
  return includedCountEntries(count).filter(([id, quantity]) => {
    if (!productChecked(count, id)) return false;
    const expected = count.expected[id] ?? 0;
    const difference = Math.abs(quantity - expected);
    return difference >= 1 && (expected === 0 || difference / Math.abs(expected) >= .5);
  }).map(([productId, quantity]) => ({ productId, quantity, expected: count.expected[productId] ?? 0 }));
}

export function canCompleteReviewedCount(count: StockCount): boolean {
  return Boolean(count.progress && uncheckedCountCells(count).length === 0 && count.completionReview === countReviewKey(count)
    && (largeCountDifferences(count).length === 0 || count.largeVarianceAcknowledgement === countReviewKey(count)));
}

/** Only fully checked products can produce an order; search never changes this list. */
export function countOrders(count: StockCount, products: Product[], suppliers: Supplier[]) {
  const supplierName = (id: string) => suppliers.find((supplier) => supplier.id === id)?.name ?? "Unknown supplier";
  return products.filter((product) => Object.hasOwn(count.quantities, product.id) && !count.excludedProductIds?.includes(product.id) && productChecked(count, product.id)).flatMap((product) => {
    const onHand = count.quantities[product.id];
    const par = parForSite(product, count.siteId);
    const suggestedOrder = suggestedOrderQuantity(product, onHand, par);
    return suggestedOrder > 0 ? [{ product, onHand, par, suggestedOrder, supplierName: supplierName(product.supplierId) }] : [];
  }).sort((a, b) => a.supplierName.localeCompare(b.supplierName, "en-GB") || a.product.name.localeCompare(b.product.name, "en-GB") || a.product.pack.localeCompare(b.product.pack, "en-GB", { numeric: true }));
}
