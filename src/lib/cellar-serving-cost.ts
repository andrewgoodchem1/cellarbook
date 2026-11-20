import { stockUnitVolumeMl, type Product } from "@/lib/cellar-data";
import { draughtPackGallons } from "@/lib/cellar-draught-count";
import { formatQuantity, money } from "@/lib/cellar-utils";

export interface ServingCost {
  label: string;
  servingsPerStockUnit: number;
  cost: number;
}

/** Theoretical yield at the current catalogue cost, before wastage. Never changes stock units. */
export function productServingCosts(product: Product): ServingCost[] {
  if (product.recipeId || !Number.isFinite(product.cost) || product.cost < 0) return [];
  if (product.category === "Draught") {
    const gallons = draughtPackGallons(product);
    if (!gallons) return [];
    const pints = gallons * 8;
    return [{ label: "pint", servingsPerStockUnit: pints, cost: product.cost / pints }];
  }
  const measures = product.category === "Spirits" ? [25, 35, 50] : product.category === "Wine" ? [125, 175, 250] : [];
  if (!measures.length) return [];
  const volume = stockUnitVolumeMl(product);
  if (!volume || !Number.isFinite(volume) || volume <= 0) return [];
  return measures.map(ml => ({ label: `${ml} ml`, servingsPerStockUnit: volume / ml, cost: product.cost * ml / volume }));
}

export function servingCostLines(product: Product): string[] {
  return productServingCosts(product).map(serving => `${money(serving.cost)} / ${serving.label}${serving.label === "pint" ? ` (${formatQuantity(serving.servingsPerStockUnit)} pints per ${product.unit})` : ""}`);
}
