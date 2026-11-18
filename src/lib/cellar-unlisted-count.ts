import { stockCategories, type Product, type StockCount } from "@/lib/cellar-data";

export function pendingCountItems(count: StockCount) {
  return (count.unlistedItems ?? []).filter((item) => !item.productId);
}

export function unlistedItemTotal(item: { quantities: Record<string, number> }) {
  return Object.values(item.quantities).reduce((sum, value) => sum + value, 0);
}

/** Register a real product and attach the original counted units exactly once. */
export function resolveUnlistedItem(count: StockCount, itemId: string, product: Product): StockCount | null {
  const item = pendingCountItems(count).find((entry) => entry.id === itemId);
  if (count.status !== "In progress" || !item || product.archived || product.recipeId || product.unit !== item.unit
    || product.category !== item.category || !product.supplierId || !Number.isFinite(product.cost) || product.cost < 0
    || Object.hasOwn(count.quantities, product.id)) return null;
  const cellarOnly = count.cellarOnlyProductIds !== undefined && product.category === "Draught";
  if (cellarOnly && Object.entries(item.quantities).some(([id, value]) => id !== count.cellarAreaId && value !== 0)) return null;
  return {
    ...count,
    ...(cellarOnly ? { cellarOnlyProductIds: [...count.cellarOnlyProductIds!, product.id] } : {}),
    unlistedItems: count.unlistedItems!.map((entry) => entry.id === itemId ? { ...entry, productId: product.id } : entry),
    quantities: { ...count.quantities, [product.id]: unlistedItemTotal(item) },
    ...(count.progress ? { progress: Object.fromEntries((count.locations ?? [{ id: "total" }]).map((area) => [area.id, [...new Set([...(count.progress?.[area.id] ?? []), ...(Object.hasOwn(item.quantities, area.id) && (!cellarOnly || area.id === count.cellarAreaId) ? [product.id] : [])])]])) } : {}),
    expected: { ...count.expected, [product.id]: product.stock[count.siteId] ?? 0 },
    locations: count.locations?.map((area) => cellarOnly && area.id !== count.cellarAreaId ? area : ({ ...area, quantities: { ...area.quantities, [product.id]: item.quantities[area.id] ?? 0 } })),
  };
}

export function validUnlistedItems(count: StockCount, previous: StockCount | undefined, isAdmin: boolean, products: Product[]): boolean {
  const items = count.unlistedItems ?? [];
  if (!Array.isArray(items) || items.length > 100 || new Set(items.map((item) => item.id)).size !== items.length) return false;
  const areaIds = new Set(count.locations?.map((area) => area.id) ?? ["total"]);
  for (const item of items) {
    const before = previous?.unlistedItems?.find((entry) => entry.id === item?.id);
    if (before?.productId) {
      if (JSON.stringify(before) !== JSON.stringify(item)) return false;
      continue; // original breakdown is audit history; active quantities live on the product line
    }
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || !item.name.trim() || item.name.length > 150
      || typeof item.pack !== "string" || !item.pack.trim() || item.pack.length > 100 || typeof item.unit !== "string" || !item.unit.trim() || item.unit.length > 30
      || !stockCategories.includes(item.category) || !item.quantities || typeof item.quantities !== "object" || Array.isArray(item.quantities)
      || Object.entries(item.quantities).some(([id, qty]) => !areaIds.has(id) || (count.cellarOnlyProductIds !== undefined && item.category === "Draught" && id !== count.cellarAreaId) || !Number.isFinite(qty) || qty < 0)) return false;
    if (item.productId && !before?.productId) {
      const product = products.find((entry) => entry.id === item.productId);
      if (!isAdmin || !before || !product) return false;
      const resolved = resolveUnlistedItem(previous!, item.id, product);
      if (!resolved || JSON.stringify({ ...item, productId: undefined }) !== JSON.stringify(before)
        || count.quantities[product.id] !== resolved.quantities[product.id] || count.expected[product.id] !== resolved.expected[product.id]
        || count.locations?.some((area) => area.quantities[product.id] !== resolved.locations?.find((entry) => entry.id === area.id)?.quantities[product.id])) return false;
    }
  }
  // Resolved records are retained; unfinished unlisted mistakes can be removed.
  if (previous?.unlistedItems?.some((item) => item.productId && !items.some((entry) => entry.id === item.id))) return false;
  return count.status !== "Complete" || pendingCountItems(count).length === 0;
}
