"use client";

import { matchesCountSearch } from "@/lib/cellar-count-range";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { productLabel, productUnitLabel, type Product, type StockCount, type Supplier } from "@/lib/cellar-data";
import { compareStockCounts, previousCompletedCounts } from "@/lib/cellar-count-comparison";
import { dateLabel, downloadCsv, formatQuantity } from "@/lib/cellar-utils";

export default function StockCountComparison({ current, counts, products, suppliers = [], search = "" }: { suppliers?: Supplier[]; search?: string; current: StockCount; counts: StockCount[]; products: Product[] }) {
  const [previousId, setPreviousId] = useState("");
  const candidates = previousCompletedCounts(counts, current);
  const previous = candidates.find((count) => count.id === previousId) ?? candidates[0];
  const productById = new Map(products.map((product) => [product.id, product]));
  const rows = previous ? compareStockCounts(current, previous).filter((row) => { const product = productById.get(row.productId); return product ? matchesCountSearch(product, search, suppliers.find((supplier) => supplier.id === product.supplierId)?.name) : !search.trim(); }).sort((a, b) => {
    const left = productById.get(a.productId);
    const right = productById.get(b.productId);
    return (left ? productLabel(left) : a.productId).localeCompare(right ? productLabel(right) : b.productId, "en-GB") || (left?.pack ?? "").localeCompare(right?.pack ?? "", "en-GB", { numeric: true });
  }) : [];
  const exportComparison = () => {
    if (!previous) return;
    downloadCsv(`stocktake-comparison-${current.siteId}-${current.date}.csv`, [
      ["Current sheet", current.id, current.date, current.status], ["Previous completed sheet", previous.id, previous.date],
      ["Product", "Pack / size", "Unit", "Previous count", "Current count", "Change"],
      ...rows.map((row) => {
        const product = productById.get(row.productId);
        return [product ? productLabel(product) : `Unavailable product (${row.productId})`, product?.pack ?? "", product ? productUnitLabel(product) : "", row.previous ?? "Not checked / not on sheet", row.current ?? "Not checked / not on sheet", row.difference ?? "Not comparable"];
      }),
    ]);
  };
  return <section className="overflow-hidden rounded-md border border-border bg-card">
    <div className="space-y-3 border-b border-border p-4 sm:px-5"><h3 className="font-heading text-xl">Variance between stocktakes</h3><p className="text-xs leading-5 text-muted-foreground">Current count minus an earlier completed count at this pub, per item and size. This is stock change, not unexplained loss: deliveries, transfers and usage between counts are not deducted. {current.status === "In progress" ? "Current figures are provisional; unchecked products are not comparable." : "Current sheet is complete."}</p>
      {previous ? <div className="flex flex-wrap gap-2"><Select value={previous.id} onValueChange={(value) => value && setPreviousId(value)}><SelectTrigger aria-label="Compare with previous stocktake" className="w-full sm:w-96"><SelectValue /></SelectTrigger><SelectContent>{candidates.map((count) => <SelectItem key={count.id} value={count.id}>{dateLabel(count.date)} · {count.type} · {count.takenBy} · {count.id}</SelectItem>)}</SelectContent></Select><Button variant="outline" onClick={exportComparison}>Export comparison CSV</Button></div> : <p className="text-sm text-muted-foreground">No earlier completed stocktake is available for this pub.</p>}
    </div>
    {previous && <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-muted/40"><tr><th className="px-4 py-3">Item / size</th><th className="px-4 py-3 text-right">Previous</th><th className="px-4 py-3 text-right">Current</th><th className="px-4 py-3 text-right">Change</th></tr></thead><tbody className="divide-y divide-border">{rows.map((row) => {
      const product = productById.get(row.productId);
      return <tr key={row.productId}><td className="px-4 py-3"><span className="block font-semibold">{product ? productLabel(product) : `Unavailable product (${row.productId})`}</span><span className="text-muted-foreground">{product?.pack ?? "Unknown pack"}{product ? ` · per ${productUnitLabel(product)}` : ""}</span></td><td className="px-4 py-3 text-right tabular-nums">{row.previous === null ? "Not checked / not on sheet" : formatQuantity(row.previous)}</td><td className="px-4 py-3 text-right tabular-nums">{row.current === null ? "Not checked / not on sheet" : formatQuantity(row.current)}</td><td className={`px-4 py-3 text-right font-semibold tabular-nums ${row.difference !== null && row.difference < 0 ? "text-warning" : ""}`}>{row.difference === null ? "Not comparable" : `${row.difference > 0 ? "+" : ""}${formatQuantity(row.difference)}`}</td></tr>;
    })}</tbody></table></div>}
  </section>;
}
