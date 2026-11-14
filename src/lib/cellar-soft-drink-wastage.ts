import { inferCaseSize, inferContainerMl, type Product } from "@/lib/cellar-data";

export function softDrinkWastageUnits(product: Product): Array<"each" | "ml" | "ml poured"> {
  return product.unit === "litre" ? ["ml poured"] : ["each", "ml"];
}

/** Quantity in the catalogue stock unit; null means packaging needs correction. */
export function softDrinkWastageStockQuantity(product: Product, quantity: number, unit: string, savedWaterParts?: number): number | null {
  if (product.category !== "Soft Drinks" || !Number.isFinite(quantity) || quantity <= 0) return null;
  if (product.unit === "litre") {
    // Existing ml records measured syrup; never reinterpret them as finished drink.
    if (unit === "ml") return quantity / 1000;
    const waterParts = savedWaterParts ?? product.postMixWaterParts;
    if (unit !== "ml poured" || typeof waterParts !== "number" || !Number.isFinite(waterParts) || waterParts <= 0) return null;
    return quantity / (1 + waterParts) / 1000;
  }
  if (unit !== "each" && unit !== "ml") return null;
  if (unit === "each" && !Number.isInteger(quantity)) return null;
  const caseSize = product.unit === "case" ? product.bottlesPerCase ?? inferCaseSize(product.pack) : 1;
  if (!caseSize || !Number.isInteger(caseSize) || caseSize <= 0) return null;
  if (unit === "each") return quantity / caseSize;
  const volume = product.containerMl ?? inferContainerMl(product.pack);
  return volume && Number.isFinite(volume) && volume > 0 ? quantity / (volume * caseSize) : null;
}
