"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { productLabel, type Product } from "@/lib/cellar-data";
import { formatQuantity } from "@/lib/cellar-utils";

export default function SpiritCountInput({ product, quantity, bottlesPerUnit, readOnly, onChange }: { product: Product; quantity: number; bottlesPerUnit: number; readOnly: boolean; onChange: (quantity: number, checked?: boolean) => void }) {
  // Only the display is normalised; opening a saved sheet must not change its stock.
  const bottles = Number((quantity * bottlesPerUnit).toFixed(10));
  const [entry, setEntry] = useState({ quantity, text: bottles === 0 ? "" : String(bottles) });
  if (entry.quantity !== quantity) setEntry({ quantity, text: bottles === 0 ? "" : String(bottles) });

  const update = (text: string) => {
    if (!/^\d*(?:\.\d*)?$/.test(text)) return;
    const value = text === "" || text === "." ? 0 : Number(text);
    if (!Number.isFinite(value)) return;
    const next = value / bottlesPerUnit;
    // Keep the typed string so leading/trailing dots survive parent autosaves.
    setEntry({ quantity: next, text });
    onChange(next, text !== "" && text !== ".");
  };

  return <div className="space-y-1">
    <label className="block text-center text-[9px] text-muted-foreground">Bottles
      {readOnly ? <span className="block py-2 text-xs font-semibold text-foreground tabular-nums">{formatQuantity(bottles)}</span>
        : <Input type="text" inputMode="decimal" value={entry.text} aria-label={`Counted bottles for ${productLabel(product)} · ${product.pack}`} onChange={(event) => update(event.target.value)} className="h-8 px-1 text-center text-xs tabular-nums" />}
    </label>
    {!readOnly && <p className="text-[9px] text-muted-foreground">Full + part bottles: 0.1 = tenth, 0.5 = half.</p>}
  </div>;
}
