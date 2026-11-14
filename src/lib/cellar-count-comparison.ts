import type { Product, StockCount } from "@/lib/cellar-data";

export function freshCountValues(products: Product[], siteId: string) {
  return {
    quantities: Object.fromEntries(products.map((product) => [product.id, 0])),
    expected: Object.fromEntries(products.map((product) => [product.id, product.stock[siteId] ?? 0])),
  };
}

/** Older completed sheets at the same pub. Saved list order breaks same-day ties. */
export function previousCompletedCounts(counts: StockCount[], current: StockCount): StockCount[] {
  const currentIndex = counts.findIndex((count) => count.id === current.id);
  return counts.filter((count, index) => count.id !== current.id && count.siteId === current.siteId && count.status === "Complete"
    && (count.date < current.date || (count.date === current.date && index > currentIndex)))
    .sort((a, b) => b.date.localeCompare(a.date) || counts.indexOf(a) - counts.indexOf(b));
}

/** Compare only like-for-like IDs; an absent line is not a zero count. */
export function compareStockCounts(current: StockCount, previous: StockCount) {
  if (current.siteId !== previous.siteId || current.id === previous.id) return [];
  return [...new Set([...Object.keys(current.quantities), ...Object.keys(previous.quantities)])].map((productId) => {
    const now = Object.hasOwn(current.quantities, productId) ? current.quantities[productId] : null;
    const before = Object.hasOwn(previous.quantities, productId) ? previous.quantities[productId] : null;
    return { productId, current: now, previous: before, difference: now !== null && before !== null ? now - before : null };
  });
}
