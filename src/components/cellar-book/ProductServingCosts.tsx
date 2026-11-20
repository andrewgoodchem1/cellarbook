import type { Product } from "@/lib/cellar-data";
import { servingCostLines } from "@/lib/cellar-serving-cost";

/** Callers must gate this price display with view-prices. */
export default function ProductServingCosts({ product }: { product: Product }) {
  const lines = servingCostLines(product);
  if (!lines.length) return null;
  return <span className="mt-1 block whitespace-normal text-[10px] font-normal text-muted-foreground" aria-label="Cost per pint or measure" title="Current catalogue cost before wastage; not selling price.">{lines.map(line => <span key={line} className="block">{line}</span>)}</span>;
}
