import type { Product } from "@/lib/cellar-data";

export const spiritTypes = ["Vodka", "Gin", "Rum", "Whisky", "Tequila", "Brandy", "Liqueurs", "Other spirits"] as const;
export type SpiritType = typeof spiritTypes[number];
export const UNCLASSIFIED_SPIRITS = "Uncategorised spirits";

/** Explicit catalogue labels only: never guess from brands or alter stock units. */
export function spiritTypeLabel(product: Pick<Product, "spiritType">): string {
  return spiritTypes.includes(product.spiritType as SpiritType) ? product.spiritType! : UNCLASSIFIED_SPIRITS;
}
