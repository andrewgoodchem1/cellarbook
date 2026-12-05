import { inferCaseSize, inferContainerMl, productLabel, type Product, type StockTransfer } from "@/lib/cellar-data";
import { draughtPackGallons } from "@/lib/cellar-draught-count";

export type LedgerSort = "category" | "value-desc" | "value-asc" | "name";
export function sortLedgerProducts(products: Product[], siteIds: string[], sort: LedgerSort, showPrices: boolean): Product[] {
  const value = (p: Product) => siteIds.reduce((sum, id) => sum + (p.stock[id] ?? 0), 0) * p.cost;
  return [...products].sort((a, b) => {
    const byName = productLabel(a).localeCompare(productLabel(b), "en-GB") || a.id.localeCompare(b.id);
    if (showPrices && (sort === "value-desc" || sort === "value-asc")) return (value(a) - value(b)) * (sort === "value-desc" ? -1 : 1) || byName;
    return sort === "name" ? byName : 0;
  });
}
export function ledgerTransfers(transfers: StockTransfer[], siteIds: string[]): StockTransfer[] {
  return transfers.filter(t => siteIds.includes(t.fromSiteId) || siteIds.includes(t.toSiteId))
    .sort((a, b) => (b.dispatchedAt ?? `${b.date}T00:00:00Z`).localeCompare(a.dispatchedAt ?? `${a.date}T00:00:00Z`) || b.id.localeCompare(a.id));
}
export function transferDirection(transfer: StockTransfer, siteIds: string[]): string {
  if (transfer.fromSiteId === transfer.toSiteId) return "Internal handover (pub total unchanged)";
  const from = siteIds.includes(transfer.fromSiteId), to = siteIds.includes(transfer.toSiteId);
  if (from && to) return "Between selected pubs (net zero after acceptance)";
  if (from) return transfer.status === "Rejected" ? "Returned to sending pub" : "Outgoing transfer";
  return transfer.status === "Pending" ? "Incoming — not yet added to stock" : transfer.status === "Rejected" ? "Rejected — not added to stock" : "Incoming — added to stock";
}

/** Current catalogue price only; unknown packaging is never converted to a zero price. */
export function supplierUnitCosts(product: Product) {
  const cost = Number.isFinite(product.cost) && product.cost >= 0 ? product.cost : null;
  let containerMl = product.containerMl ?? inferContainerMl(product.pack);
  let containers: number | undefined;
  let volumeMl: number | undefined;
  const unit = product.unit.trim().toLowerCase();
  if (product.category === "Draught") {
    const gallons = draughtPackGallons(product);
    volumeMl = gallons ? gallons * 4546.09 : undefined;
    if (volumeMl) { containerMl = volumeMl; containers = 1; }
  } else if (unit === "litre") {
    volumeMl = 1000; // syrup litre for post-mix; never silently treated as finished drink
  } else if (unit === "ml") {
    volumeMl = 1;
  } else if (["each", "bottle", "container"].includes(unit)) {
    containers = 1; volumeMl = containerMl;
  } else if (unit === "case" || /^case of \d+$/.test(unit)) {
    containers = product.bottlesPerCase ?? inferCaseSize(product.pack) ?? Number(unit.match(/^case of (\d+)$/)?.[1] || 0);
    if (!Number.isInteger(containers) || containers <= 0) containers = undefined;
    if (containers && containerMl) volumeMl = containers * containerMl;
  }
  if (!volumeMl || !Number.isFinite(volumeMl) || volumeMl <= 0) volumeMl = undefined;
  const syrup = product.category === "Soft Drinks" && unit === "litre";
  return {
    costPerStockUnit: cost,
    containersPerStockUnit: containers ?? null,
    containerMl: containerMl && containerMl > 0 ? containerMl : null,
    costPerContainer: cost !== null && containers ? cost / containers : null,
    costPerLitre: cost !== null && volumeMl ? cost / volumeMl * 1000 : null,
    litreBasis: syrup ? "syrup" : "product",
    finishedCostPerLitre: syrup && cost !== null && product.postMixWaterParts !== undefined && Number.isFinite(product.postMixWaterParts) && product.postMixWaterParts > 0 ? cost / (1 + product.postMixWaterParts) : null,
  };
}
