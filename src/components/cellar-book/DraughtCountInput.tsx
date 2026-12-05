"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { productLabel, type Product } from "@/lib/cellar-data";
import { draughtCountBreakdown, draughtCountQuantity } from "@/lib/cellar-draught-count";
import { formatQuantity } from "@/lib/cellar-utils";

export default function DraughtCountInput({ product, quantity, capacity, readOnly, onChange }: { product: Product; quantity: number; capacity: number; readOnly: boolean; onChange: (quantity: number, checked?: boolean) => void }) {
  const initial = draughtCountBreakdown(quantity, capacity);
  const [entry, setEntry] = useState({ quantity, full: initial.full ? String(initial.full) : "", gallons: initial.gallons ? String(initial.gallons) : "" });
  // Sync remote/saved changes without rounding the canonical stock quantity on mount.
  if (entry.quantity !== quantity) setEntry({ quantity, full: initial.full ? String(initial.full) : "", gallons: initial.gallons ? String(initial.gallons) : "" });
  const update = (field: "full" | "gallons", value: string) => {
    const next = { ...entry, [field]: value };
    const result = draughtCountQuantity(Number(next.full), Number(next.gallons), capacity);
    if (result === null) return;
    setEntry({ ...next, quantity: result });
    onChange(result, next.full !== "" || next.gallons !== "");
  };
  return <div className="space-y-1"><div className="grid grid-cols-2 gap-1">
    <label className="text-center text-[9px] text-muted-foreground">Full {product.unit}s{readOnly ? <span className="block py-2 text-xs text-foreground">{initial.full}</span> : <Input aria-label={`Full ${product.unit}s for ${productLabel(product)} · ${product.pack}`} type="number" min="0" step="1" value={entry.full} onChange={(event) => update("full", event.target.value)} className="h-8 px-1 text-center text-xs" />}</label>
    <label className="text-center text-[9px] text-muted-foreground">UK gallons{readOnly ? <span className="block py-2 text-xs text-foreground">{formatQuantity(initial.gallons)}</span> : <Input aria-label={`Part-used UK gallons for ${productLabel(product)} · ${product.pack}`} type="number" min="0" step="any" value={entry.gallons} onChange={(event) => update("gallons", event.target.value)} className="h-8 px-1 text-center text-xs" />}</label>
  </div><p className="text-[9px] text-muted-foreground">Gallons in part-used {product.unit}s only. Total {formatQuantity(quantity)} {product.unit}s.</p></div>;
}
