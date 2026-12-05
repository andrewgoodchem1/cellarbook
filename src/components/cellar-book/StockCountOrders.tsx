"use client";

import { Button } from "@/components/ui/button";
import { countOrders, uncheckedCountCells } from "@/lib/cellar-count-progress";
import { productLabel, productUnitLabel, type Product, type StockCount, type Supplier } from "@/lib/cellar-data";
import { downloadCsv, formatQuantity } from "@/lib/cellar-utils";

export default function StockCountOrders({ count, products, suppliers, siteName }: { count: StockCount; products: Product[]; suppliers: Supplier[]; siteName: string }) {
  const lines = countOrders(count, products, suppliers);
  const groups = [...new Set(lines.map((line) => line.product.supplierId))];
  const provisional = count.status !== "Complete";
  const exportSupplier = (supplierId: string) => {
    const supplierLines = lines.filter((line) => line.product.supplierId === supplierId);
    downloadCsv(`order-${count.siteId}-${supplierId.replace(/[^a-zA-Z0-9_-]/g, "-")}-${count.date}.csv`, [
      ["Pub", "Count date", "Supplier", "Product", "Pack / size", "On hand", "Par", "Order quantity", "Stock unit", "Status"],
      ...supplierLines.map(({ product, onHand, par, suggestedOrder, supplierName }) => [siteName, count.date, supplierName, productLabel(product), product.pack, onHand, par, suggestedOrder, productUnitLabel(product), provisional ? "Provisional - in progress" : "Completed count"]),
    ]);
  };
  return <section aria-label="Supplier order lists" className="space-y-3 rounded-md border border-border bg-card p-4 sm:px-5"><h2 className="font-heading text-xl">Order lists by supplier</h2><p className="text-xs text-muted-foreground">{provisional ? "Provisional: " : ""}Only products checked in every location are included. {uncheckedCountCells(count).length} unchecked product/location entries are excluded. Whole stock units are rounded up to reach this pub’s par. Exporting does not place an order or change stock. Search filters do not alter these lists.</p>
    {groups.length === 0 && <p className="text-sm">No checked products need ordering.</p>}
    {groups.map((id) => <details key={id} className="rounded border border-border p-3"><summary className="cursor-pointer text-sm font-semibold">{lines.find((line) => line.product.supplierId === id)?.supplierName} · {lines.filter((line) => line.product.supplierId === id).length} items</summary><div className="mt-3 space-y-2">{lines.filter((line) => line.product.supplierId === id).map(({ product, onHand, par, suggestedOrder }) => <div key={product.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-xs"><span>{productLabel(product)} · {product.pack}<span className="block text-muted-foreground">On hand {formatQuantity(onHand)} · par {formatQuantity(par)}</span></span><strong>Order {suggestedOrder} {productUnitLabel(product)}</strong></div>)}<Button size="sm" variant="outline" onClick={() => exportSupplier(id)}>Export this supplier’s order</Button></div></details>)}
  </section>;
}
