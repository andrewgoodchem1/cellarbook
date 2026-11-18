"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { stockCategories, type StockCategory, type StockCount } from "@/lib/cellar-data";
import { pendingCountItems, unlistedItemTotal } from "@/lib/cellar-unlisted-count";
import { formatQuantity } from "@/lib/cellar-utils";
import { toast } from "sonner";

export default function UnlistedCountItems({ count, onChange }: { count: StockCount; onChange: (count: StockCount) => void }) {
  const [form, setForm] = useState({ name: "", pack: "", unit: "bottle", category: "Wine" as StockCategory });
  const areas = count.locations ?? [{ id: "total", name: "Pub total" }];
  const pending = pendingCountItems(count);
  const editable = count.status === "In progress";
  const add = () => {
    if (!editable || !form.name.trim() || !form.pack.trim()) { toast.error("Enter the product name and pack / size."); return; }
    if ((count.unlistedItems?.length ?? 0) >= 100) { toast.error("This count already has 100 unlisted items."); return; }
    onChange({ ...count, unlistedItems: [...(count.unlistedItems ?? []), { ...form, name: form.name.trim(), pack: form.pack.trim(), id: crypto.randomUUID(), quantities: {} }] });
    setForm({ ...form, name: "", pack: "" });
  };
  return <section aria-label="Unlisted products" className="space-y-3 rounded-md border border-warning/40 bg-card p-4">
    <div><h2 className="text-sm font-semibold">Unlisted products {pending.length > 0 && `· ${pending.length} need setup`}</h2><p className="mt-1 text-xs text-muted-foreground">Found something missing from the catalogue? Record its exact size and stock unit here, then count each location. It is flagged in Products for a Group Admin to add the supplier and cost price. Save progress now; finish setup before completing the stocktake. Check the catalogue first to avoid duplicates.</p></div>
    {editable && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      <div className="space-y-1"><Label htmlFor="unlisted-name">Product name</Label><Input id="unlisted-name" maxLength={150} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="unlisted-pack">Pack / size</Label><Input id="unlisted-pack" maxLength={100} placeholder="e.g. 750ml bottle" value={form.pack} onChange={(e) => setForm({ ...form, pack: e.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor="unlisted-category">Category</Label><Select value={form.category} onValueChange={(value) => value && setForm({ ...form, category: value as StockCategory, unit: value === "Spirits" ? "each" : value === "Wine" ? "bottle" : value === "Draught" ? "keg" : "case" })}><SelectTrigger id="unlisted-category" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{stockCategories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-1"><Label htmlFor="unlisted-unit">Count unit</Label><Select value={form.unit} onValueChange={(value) => value && setForm({ ...form, unit: value })}><SelectTrigger id="unlisted-unit" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(form.category === "Spirits" ? ["each"] : form.category === "Draught" ? ["keg", "cask"] : form.category === "Wine" || ["Bottled Beer", "Cider", "Alcopops"].includes(form.category) ? ["bottle", "case"] : form.category === "Soft Drinks" ? ["case", "litre"] : ["each", "case", "pack"]).map((unit) => <SelectItem key={unit} value={unit}>{unit}</SelectItem>)}</SelectContent></Select></div>
      <Button className="self-end" onClick={add}>Add unlisted product</Button>
    </div>}
    {(count.unlistedItems ?? []).map((item) => <article key={item.id} className="space-y-2 border-t border-border pt-3"><p className="text-xs font-semibold">{item.name} · {item.pack} · {item.productId ? "Added to catalogue; count above" : `Needs supplier & price · ${formatQuantity(unlistedItemTotal(item))} ${item.unit} total`}</p>{!item.productId && editable && <Button variant="outline" size="sm" onClick={() => { if (window.confirm(`Remove unlisted entry ${item.name} and its counts?`)) onChange({ ...count, unlistedItems: count.unlistedItems!.filter((entry) => entry.id !== item.id) }); }}>Remove mistaken entry</Button>}{!item.productId && <div className="flex flex-wrap gap-3">{areas.filter((area) => count.cellarOnlyProductIds === undefined || item.category !== "Draught" || area.id === count.cellarAreaId).map((area) => <label key={area.id} className="w-36 text-xs">{area.name} ({item.unit})<Input aria-label={`${item.name} at ${area.name}`} type="number" min="0" step="any" readOnly={!editable} value={item.quantities[area.id] || ""} onChange={(event) => {
      const qty = Number(event.target.value);
      if (!Number.isFinite(qty) || qty < 0) return;
      onChange({ ...count, unlistedItems: count.unlistedItems!.map((entry) => entry.id === item.id ? { ...entry, quantities: { ...entry.quantities, [area.id]: qty } } : entry) });
    }} /></label>)}</div>}</article>)}
    {pending.length > 0 && <Link href="/products" className="inline-block text-xs font-semibold text-primary underline">Open Products · needs setup</Link>}
  </section>;
}
