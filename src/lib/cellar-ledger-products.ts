import type { CellarState, Product } from "@/lib/cellar-data";

/** Keep relevant historical lines after supplier reassignment, not other pubs' catalogue. */
export function productsForLedger(data: CellarState, siteIds: string[]): Product[] {
  const sites = new Set(siteIds);
  const supplierIds = new Set(data.suppliers.filter((supplier) => supplier.sites.some((id) => sites.has(id))).map((supplier) => supplier.id));
  const historical = new Set<string>();
  for (const document of data.documents) {
    if (!sites.has(document.siteId) || document.status !== "Approved" || document.type === "Invoice") continue;
    for (const line of document.lines) if (line.productId) historical.add(line.productId);
  }
  for (const count of data.counts) if (sites.has(count.siteId)) for (const id of Object.keys(count.quantities)) if (!count.excludedProductIds?.includes(id)) historical.add(id);
  for (const transfer of data.transfers) if (sites.has(transfer.fromSiteId) || sites.has(transfer.toSiteId)) historical.add(transfer.productId);
  return data.products.filter((product) => !product.recipeId && siteIds.length > 0 && (supplierIds.has(product.supplierId)
    || historical.has(product.id) || siteIds.some((id) => (product.stock[id] ?? 0) !== 0 || (product.opening[id] ?? 0) !== 0)));
}
