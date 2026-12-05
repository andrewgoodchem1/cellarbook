"use client";

import { useState, type ReactNode } from "react";
import { productLabel, type Product } from "@/lib/cellar-data";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatQuantity } from "@/lib/cellar-utils";

export default function StockCountSizeGroup({ products, quantities, children, focusedId }: { focusedId?: string; products: Product[]; quantities: Record<string, number>; children: (product: Product) => ReactNode }) {
  const [selectedId, setSelectedId] = useState(products.find((product) => product.id === focusedId)?.id ?? products[0]?.id ?? "");
  const selected = products.find((product) => product.id === selectedId) ?? products[0];
  if (!selected) return null;
  return <div className="border-b border-border">
    {selected.category === "Draught" && <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3 sm:px-5"><h5 className="text-sm font-semibold">{productLabel(selected)}</h5><Select value={selected.id} onValueChange={(value) => value && setSelectedId(value)}><SelectTrigger aria-label={`Count size for ${productLabel(selected)}`} className="w-full sm:w-60"><SelectValue /></SelectTrigger><SelectContent>{products.map((product) => <SelectItem key={product.id} value={product.id}>{product.pack} · counted {formatQuantity(quantities[product.id] ?? 0)}</SelectItem>)}</SelectContent></Select><p className="w-full text-[10px] text-muted-foreground">Select each size to count it. All sizes are saved independently; switching does not clear a count.</p></div>}
    {children(selected)}
  </div>;
}
