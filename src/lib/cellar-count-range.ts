import { productLabel, type Product, type Site, type StockCount } from "@/lib/cellar-data";

export function includedCountEntries(count: StockCount): [string, number][] {
  const excluded = new Set(count.excludedProductIds ?? []);
  return Object.entries(count.quantities).filter(([id]) => !excluded.has(id));
}

export function matchesCountSearch(product: Product, query: string, supplierName = ""): boolean {
  const normalise = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const haystack = normalise(`${productLabel(product)} ${product.pack} ${product.category} ${product.spiritType ?? ""} ${supplierName}`);
  return normalise(query).trim().split(/\s+/).every((word) => haystack.includes(word));
}

/** Retain the original figures for undo, but never treat a removed line as zero stock. */
export function setCountProductSold(count: StockCount, productId: string, sold: boolean): StockCount {
  if (count.status !== "In progress" || !Object.hasOwn(count.quantities, productId)) return count;
  const ids = new Set(count.excludedProductIds ?? []);
  if (sold) ids.delete(productId); else ids.add(productId);
  return { ...count, excludedProductIds: [...ids] };
}

export function setSiteProductSold(site: Site, productId: string, sold: boolean): Site {
  const ids = new Set(site.stockCountExcludedProductIds ?? []);
  if (sold) ids.delete(productId); else ids.add(productId);
  return { ...site, stockCountExcludedProductIds: [...ids] };
}

export function validProductIdList(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every((id) => typeof id === "string" && id.length > 0 && id.length <= 200) && new Set(value).size === value.length);
}

export function validCountExclusions(count: StockCount, previous?: StockCount): boolean {
  if (!validProductIdList(count.excludedProductIds)) return false;
  if (previous?.excludedProductIds && count.excludedProductIds === undefined) return false;
  if (previous?.status === "Complete" && JSON.stringify(count.excludedProductIds ?? []) !== JSON.stringify(previous.excludedProductIds ?? [])) return false;
  return (count.excludedProductIds ?? []).every((id) => Object.hasOwn(count.quantities, id));
}
