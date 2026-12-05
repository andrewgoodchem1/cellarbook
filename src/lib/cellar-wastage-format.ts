import { inferContainerMl, stockCategories, stockUnitVolumeMl, type Product } from "@/lib/cellar-data";

/** Display only: never change the saved quantities, stock units or costs. */
export function spiritWastageQuantityLabel(quantity: number, unit: string, product: Product | undefined): string | null {
  if (product?.category !== "Spirits") return null;
  const mlPerUnit = unit === "ml" ? 1
    : unit === "bottle" || unit === "each" ? product.containerMl ?? inferContainerMl(product.pack)
    : unit === product.unit || unit === `case of ${product.bottlesPerCase}` ? stockUnitVolumeMl(product)
    : undefined;
  if (!mlPerUnit) return null; // Do not guess unknown legacy volumes.
  const ml = quantity * mlPerUnit;
  const shots = ml / 25;
  const number = (value: number) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: 4 }).format(value);
  return `${number(shots)} ${shots === 1 ? "shot" : "shots"} (${number(ml)} ml)`;
}

export function wastageCategory(product: Product | undefined): string {
  return product?.category ?? "Uncategorised";
}

export function wastageCategoryHeading(category: string): string {
  return category === "Spirits" ? "Spirits · 25 ml per shot" : category;
}

export function sortWastageReportRows<T extends { category: string; itemName: string; siteName: string }>(rows: T[]): T[] {
  const rank = (category: string) => {
    const index = stockCategories.indexOf(category as Product["category"]);
    return index < 0 ? stockCategories.length : index;
  };
  return [...rows].sort((a, b) => rank(a.category) - rank(b.category)
    || a.category.localeCompare(b.category)
    || a.itemName.localeCompare(b.itemName, "en-GB", { numeric: true, sensitivity: "base" })
    || a.siteName.localeCompare(b.siteName));
}
