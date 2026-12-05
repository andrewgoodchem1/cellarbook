"use client";

import { useState } from "react";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { productLabel, productUnitLabel, type Product } from "@/lib/cellar-data";
import { supplierUnitCosts } from "@/lib/cellar-ledger-tools";
import { money, formatQuantity } from "@/lib/cellar-utils";

export default function SupplierCostComparison() {
  const { data, allowedSiteIds, canDo } = useCellarBook();
  const [firstId, setFirstId] = useState("");
  const [secondId, setSecondId] = useState("");
  const [query, setQuery] = useState("");
  if (!canDo("view-prices")) return null;
  // Only active suppliers serving a permitted pub. Does not grant cross-org or other-pub access.
  const suppliers = data.suppliers.filter(s => !s.archived && s.sites.some(id => allowedSiteIds.includes(id)));
  const products = data.products.filter(p => !p.archived && !p.recipeId && suppliers.some(s => s.id === p.supplierId));
  const supplier = (p: Product) => suppliers.find(s => s.id === p.supplierId)?.name ?? "Unknown supplier";
  const label = (p: Product) => `${productLabel(p)} · ${p.pack} · ${supplier(p)}`;
  const first = products.find(p => p.id === firstId), second = products.find(p => p.id === secondId);
  const matches = products.filter(p => `${label(p)} ${p.category}`.toLowerCase().includes(query.trim().toLowerCase()) || p.id === firstId || p.id === secondId);
  const display = (value: number | null) => value === null ? "Unavailable — check packaging" : money(value);
  const costs = first && second ? [supplierUnitCosts(first), supplierUnitCosts(second)] : [];
  const sameBasis = costs.length === 2 && costs[0].litreBasis === costs[1].litreBasis;
  return <section className="space-y-3 rounded-md border border-border bg-card p-4 sm:p-5" aria-label="Compare supplier costs">
    <h3 className="font-heading text-xl">Compare the same item across suppliers</h3>
    <p className="text-xs text-muted-foreground">Choose two catalogue entries, for example the same spirit from St Austell and Venus. Names can differ, so confirm the exact brand, flavour and strength yourself. This compares current catalogue costs, not live supplier quotes, VAT or delivery terms. Records and stock are never merged. Options include active suppliers serving any of your assigned pubs.</p>
    <Input aria-label="Find supplier comparison products" placeholder="Find a product or supplier…" value={query} onChange={event => setQuery(event.target.value)} />
    <div className="grid gap-3 sm:grid-cols-2">{[{ title: "First supplier product", id: firstId, set: setFirstId }, { title: "Second supplier product", id: secondId, set: setSecondId }].map(choice => <div key={choice.title} className="space-y-1"><p className="text-xs font-medium">{choice.title}</p><Select value={products.some(p => p.id === choice.id) ? choice.id : "choose"} items={{ choose: "Choose product", ...Object.fromEntries(products.map(p => [p.id, label(p)])) }} onValueChange={value => choice.set(value === "choose" ? "" : value ?? "")}><SelectTrigger aria-label={choice.title} className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="choose">Choose product</SelectItem>{matches.map(p => <SelectItem key={p.id} value={p.id}>{label(p)}</SelectItem>)}</SelectContent></Select></div>)}</div>
    <div className="grid gap-3 sm:grid-cols-2">{[first, second].map((p, i) => { if (!p) return null; const cost = supplierUnitCosts(p); return <article key={`${i}:${p.id}`} className="min-w-0 space-y-1 rounded-md border border-border p-3 text-xs">
      <h4 className="break-words font-semibold">{label(p)}</h4>
      <p>Per {productUnitLabel(p)}: {display(cost.costPerStockUnit)}</p>
      <p>Per bottle/container: {display(cost.costPerContainer)}{cost.containerMl ? ` · ${formatQuantity(cost.containerMl!)} ml` : ""}</p>
      <p>Per litre of {cost.litreBasis}: {display(cost.costPerLitre)}</p>
      {cost.litreBasis === "syrup" && <p>Per finished litre at saved dilution: {display(cost.finishedCostPerLitre)}</p>}
    </article>; })}</div>
    {first && second && <p className="text-xs font-medium">{first.id === second.id ? "Choose two different records to compare." : first.supplierId === second.supplierId ? "These records use the same supplier; choose another supplier to compare offers." : first.category !== second.category ? "Different catalogue categories: review whether these are truly the same item before comparing." : !sameBasis ? "Different bases: syrup and ready-to-drink litres cannot be compared directly." : costs.some(c => c.costPerLitre === null) ? "Per-litre difference unavailable until both pack volumes are known." : `Per-litre cost difference: ${money(Math.abs(costs[0].costPerLitre! - costs[1].costPerLitre!))}. ${costs[0].costPerLitre === costs[1].costPerLitre ? "Same cost per litre." : `${supplier(costs[0].costPerLitre! < costs[1].costPerLitre! ? first : second)} is lower per litre, if these are the same item.`}`}</p>}
    {!products.length && <p className="text-xs text-muted-foreground">No active catalogue products from suppliers assigned to your pubs.</p>}
  </section>;
}
