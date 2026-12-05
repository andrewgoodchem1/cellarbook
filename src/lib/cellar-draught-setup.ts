import type { Product, SiteDraughtLine, Supplier } from "@/lib/cellar-data";

export function productsForPubDraught(products: Product[], suppliers: Supplier[], siteId: string): Product[] {
  const assigned = new Set(suppliers.filter((supplier) => !supplier.archived && supplier.sites.includes(siteId)).map((supplier) => supplier.id));
  return products.filter((product) => product.category === "Draught" && !product.archived && !product.recipeId && assigned.has(product.supplierId));
}

/** Existing ineligible lines can remain unchanged or be removed, never newly added or edited. */
export function validPubDraughtSetup(lines: SiteDraughtLine[], previous: SiteDraughtLine[], eligibleIds: Set<string>): boolean {
  if (new Set(lines.map((line) => line.productId)).size !== lines.length) return false;
  return lines.every((line) => Number.isFinite(line.cleaningPints) && line.cleaningPints > 0
    && (eligibleIds.has(line.productId) || previous.some((saved) => saved.productId === line.productId && saved.cleaningPints === line.cleaningPints)));
}
