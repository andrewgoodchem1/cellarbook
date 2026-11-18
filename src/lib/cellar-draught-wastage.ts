/** UK imperial pint in ml. Store draught losses in ml regardless of entry unit. */
export const UK_PINT_ML = 568.26125;
export function draughtWastageMl(quantity: number, unit: string): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (unit === "pint") return quantity * UK_PINT_ML;
  return unit === "ml" ? quantity : null;
}
