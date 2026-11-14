import { inferCaseSize, stockUnitVolumeMl, type Product, type Supplier } from "@/lib/cellar-data";
import type { WastageRecord } from "@/lib/cellar-operations";

export function productServesSites(product: Product, suppliers: Supplier[], siteIds: string[]): boolean {
  return Boolean(product.recipeId) || suppliers.some((supplier) => supplier.id === product.supplierId && !supplier.archived && supplier.sites.some((id) => siteIds.includes(id)));
}
export function wastageEntryUnit(product: Product): string {
  return ["Draught", "Spirits", "Wine"].includes(product.category) ? "ml" : product.unit === "case" ? "each" : product.unit;
}
export function wastageStockQuantity(product: Product, quantity: number, unit: string): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (unit === "ml") {
    let volume = stockUnitVolumeMl(product);
    if (!volume && product.category === "Draught") {
      const gallons = product.pack.match(/(\d+(?:\.\d+)?)\s*gallon/i);
      if (gallons) volume = Number(gallons[1]) * 4546.09;
    }
    return volume && volume > 0 ? quantity / volume : null;
  }
  if (unit === "each" && product.unit === "case") {
    if (!Number.isInteger(quantity)) return null;
    const size = product.bottlesPerCase ?? inferCaseSize(product.pack) ?? Number(product.pack.match(/^(\d+)\s*[×x]/i)?.[1]);
    return size && Number.isInteger(size) && size > 0 ? quantity / size : null;
  }
  if (unit === "each" && ["bottle", "can", "each"].includes(product.unit)) return quantity;
  return unit === product.unit || (product.unit === "case" && Boolean(product.bottlesPerCase) && unit === `case of ${product.bottlesPerCase}`) ? quantity : null;
}
export function wastageRecordStockQuantity(product: Product, record: Pick<WastageRecord, "quantity" | "unit">): number | null {
  return wastageStockQuantity(product, record.quantity, record.unit);
}

// UK imperial pint, Weights and Measures Act 1985 Schedule 1 Part IV.
export const UK_PINT_ML = 568.26125;

/** Draught form input is UK pints; records stay in ml for existing stock/report logic. */
export function wastageInputQuantity(product: Product, quantity: number, unit: string): number {
  return product.category === "Draught" ? quantity * UK_PINT_ML : unit === "ml" ? Math.round(quantity) : quantity;
}

export function draughtCostPerUkPint(product: Product): number | null {
  const stockQuantity = wastageStockQuantity(product, UK_PINT_ML, "ml");
  return stockQuantity === null || !Number.isFinite(product.cost) || product.cost < 0 ? null : product.cost * stockQuantity;
}
