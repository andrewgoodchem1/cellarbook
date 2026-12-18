import type { CellarState, Product } from "@/lib/cellar-data";

/** Preserve the pub-range basis used by historical draught cost estimates.
 * Entry eligibility is separate; saved history is never filtered or rewritten. */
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

/** Entry uses the organisation catalogue, not stocktake or supplier ranging.
 * Callers independently enforce membership, assigned pubs and wastage permission. */
export function productsForWastageEntry(data: Pick<CellarState, "products" | "sites" | "cocktailRecipes">, siteId: string): Product[] {
  if (!data.sites.some(site => site.id === siteId)) return [];
  return data.products.filter(product => !product.archived && (!product.recipeId || data.cocktailRecipes.some(recipe => recipe.id === product.recipeId && (recipe.premixStockMlBySite[siteId] ?? 0) > 0)));
}

export function searchWastageProducts(products: Product[], suppliers: Pick<CellarState, "suppliers">["suppliers"], query: string): Product[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return products.filter(product => {
    const supplier = suppliers.find(supplier => supplier.id === product.supplierId);
    const text = [product.name, product.flavour, product.pack, product.category, product.spiritType, supplier?.name].filter(Boolean).join(" ").toLocaleLowerCase();
    return terms.every(term => text.includes(term));
  });
}
