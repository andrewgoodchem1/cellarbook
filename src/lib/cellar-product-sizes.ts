import { productCategoryLabel } from "@/lib/cellar-draught-types";
import { productLabel, type Product } from "@/lib/cellar-data";

export function normalizedPack(pack: string): string {
  return pack.toLowerCase().replace(/litres?|liters?/g, "l").replace(/\s+/g, "").trim();
}

// Group for display only: each size retains its ID, cost, par and stock history.
export function productSizeGroups(products: Product[]): Array<{ id: string; label: string; products: Product[] }> {
  const groups = new Map<string, { id: string; label: string; products: Product[] }>();
  for (const product of products) {
    const key = product.category === "Draught" && !product.recipeId
      ? JSON.stringify([product.name.trim().toLowerCase(), (product.flavour ?? "").trim().toLowerCase(), product.supplierId, productCategoryLabel(product), product.unit])
      : product.id;
    const group = groups.get(key) ?? { id: key, label: productLabel(product), products: [] };
    group.products.push(product);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function newProductSize(source: Product, pack: string, cost: number, par: number, siteIds: string[], id: string): Product {
  const stock = Object.fromEntries(siteIds.map((siteId) => [siteId, 0]));
  return { ...source, id, pack: pack.trim(), cost, par, parBySite: {}, stock, opening: { ...stock }, archived: false };
}
