import type { CellarState, Product } from "@/lib/cellar-data";

/** New entries follow the pub's active supplier/range, not the whole group catalogue.
 * Kept history is never filtered away or rewritten when a supplier changes. */
export function productsForPubWastage(data: Pick<CellarState, "products" | "suppliers" | "sites" | "cocktailRecipes">, siteId: string): Product[] {
  const site = data.sites.find(site => site.id === siteId);
  if (!site) return [];
  const suppliers = new Set(data.suppliers.filter(s => !s.archived && s.sites.includes(siteId)).map(s => s.id));
  const excluded = new Set(site.stockCountExcludedProductIds ?? []);
  return data.products.filter(p => {
    if (p.archived || excluded.has(p.id)) return false;
    if (p.recipeId) return data.cocktailRecipes.some(recipe => recipe.id === p.recipeId && (recipe.premixStockMlBySite[siteId] ?? 0) > 0);
    return suppliers.has(p.supplierId);
  });
}
