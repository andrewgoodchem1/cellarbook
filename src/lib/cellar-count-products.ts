import type { Product, StockCategory, Supplier } from "@/lib/cellar-data";

export function productsForSiteCount(products: Product[], suppliers: Supplier[], siteId: string, category?: StockCategory): Product[] {
  const supplierIds = new Set(suppliers.filter((supplier) => !supplier.archived && supplier.sites.includes(siteId)).map((supplier) => supplier.id));
  return products.filter((product) => !product.archived && !product.recipeId && supplierIds.has(product.supplierId) && (!category || product.category === category));
}
