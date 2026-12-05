import { productLabel, type Product } from "@/lib/cellar-data";
import { draughtTypeLabel } from "@/lib/cellar-draught-types";
import { draughtPackGallons, UK_GALLON_LITRES } from "@/lib/cellar-draught-count";
import type { WastageRecord } from "@/lib/cellar-operations";

const normal = (value: string) => value.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
/** Presentation identity only. Never merge stock IDs, counts or keg balances. */
export function draughtWastageIdentity(product: Product): string {
  return JSON.stringify([normal(product.name), normal(product.flavour ?? ""), draughtTypeLabel(product)]);
}
export function wastagePickerProducts(products: Product[]): Product[] {
  const seen = new Set<string>();
  return [...products].filter(product => !product.archived).sort((a, b) => a.id.localeCompare(b.id)).filter(product => {
    if (product.category !== "Draught") return true;
    const key = draughtWastageIdentity(product);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
export function draughtWastageEstimate(product: Product, products: Product[], quantityMl: number): number | null {
  const key = draughtWastageIdentity(product);
  // Average per-litre rates, not keg prices. Equal weight to each distinct size
  // (duplicate supplier records of that size are averaged first).
  const sizes = new Map<number, number[]>();
  for (const item of products.filter(p => !p.archived && p.category === "Draught" && draughtWastageIdentity(p) === key)) {
    const gallons = draughtPackGallons(item);
    if (!gallons || !Number.isFinite(item.cost) || item.cost < 0) continue;
    const ml = Number((gallons * UK_GALLON_LITRES * 1000).toFixed(6));
    sizes.set(ml, [...(sizes.get(ml) ?? []), item.cost / ml]);
  }
  if (!sizes.size || !Number.isFinite(quantityMl) || quantityMl < 0) return null;
  const rates = [...sizes.values()].map(values => values.reduce((sum, value) => sum + value, 0) / values.length);
  return quantityMl * rates.reduce((sum, value) => sum + value, 0) / rates.length;
}
export function wastageGroupKey(record: WastageRecord, products: Product[]): string {
  const product = products.find(p => p.id === record.productId);
  // Only volume-compatible records combine. Legacy keg-unit rows remain separate.
  return JSON.stringify([record.siteId, product?.category === "Draught" && record.unit === "ml" ? draughtWastageIdentity(product) : record.productId, record.unit]);
}
export function wastageDisplayName(record: WastageRecord, products: Product[]): string {
  const product = products.find(p => p.id === record.productId);
  return product?.category === "Draught" ? productLabel(product) : record.itemName;
}
