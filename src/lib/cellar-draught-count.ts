import type { Product, Role, StockCount } from "@/lib/cellar-data";

export const UK_GALLON_LITRES = 4.54609;

export function draughtPackGallons(product: Product): number | null {
  if (product.category !== "Draught" || !["keg", "cask"].includes(product.unit)) return null;
  const match = product.pack.match(/\b(\d+(?:\.\d+)?)\s*(uk\s*)?(gallons?|gal|litres?|liters?|l)\b/i);
  if (!match || /\b(us|american)\b/i.test(product.pack)) return null;
  const volume = Number(match[1]);
  if (!Number.isFinite(volume) || volume <= 0) return null;
  return /^gal/i.test(match[3]) ? volume : volume / UK_GALLON_LITRES;
}

export function draughtCountQuantity(full: number, gallons: number, capacity: number): number | null {
  if (!Number.isInteger(full) || full < 0 || !Number.isFinite(gallons) || gallons < 0 || !Number.isFinite(capacity) || capacity <= 0) return null;
  return full + gallons / capacity;
}

export function draughtCountBreakdown(quantity: number, capacity: number) {
  const full = Math.floor(Math.max(0, quantity));
  return { full, gallons: Number(((Math.max(0, quantity) - full) * capacity).toFixed(6)) };
}

export function mayDeleteStockCount(role: Role, allowedSiteIds: string[], count: StockCount): boolean {
  return role === "Group Admin" && allowedSiteIds.includes(count.siteId);
}
