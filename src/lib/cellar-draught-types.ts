import { spiritTypes, spiritTypeLabel, UNCLASSIFIED_SPIRITS } from "@/lib/cellar-spirit-types";
import { stockCategories, type Product } from "@/lib/cellar-data";

export const draughtTypes = ["Draught beer", "Draught cider", "Cask ale"] as const;
export type DraughtType = typeof draughtTypes[number];

/** Display fallback only: never rewrite saved categories or infer cider from a name. */
export function draughtTypeLabel(product: Pick<Product, "draughtType" | "pack" | "unit">): DraughtType {
  if (draughtTypes.includes(product.draughtType as DraughtType)) return product.draughtType as DraughtType;
  return product.unit === "cask" || /\bcask\b/i.test(product.pack) ? "Cask ale" : "Draught beer";
}

export function productCategoryLabel(product: Product): string {
  return product.category === "Draught" ? draughtTypeLabel(product) : product.category === "Spirits" ? spiritTypeLabel(product) : product.category;
}

export function productSections(products: Product[]): Array<{ label: string; products: Product[] }> {
  return stockCategories.flatMap<{ label: string; products: Product[] }>((category) => {
    const items = products.filter((product) => product.category === category);
    if (category === "Draught") return draughtTypes.flatMap((label) => {
      const matching = items.filter((product) => draughtTypeLabel(product) === label);
      return matching.length ? [{ label, products: matching }] : [];
    });
    if (category === "Spirits") return [...spiritTypes, UNCLASSIFIED_SPIRITS].flatMap((label) => {
      const matching = items.filter((product) => spiritTypeLabel(product) === label);
      return matching.length ? [{ label, products: matching }] : [];
    });
    return items.length ? [{ label: category, products: items }] : [];
  });
}
