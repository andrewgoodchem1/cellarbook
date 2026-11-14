"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useMemo, useState } from "react";
import { Download, LockKeyhole, Plus, Save, ClipboardCheck, CheckCircle2, AlertTriangle, ShoppingCart, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { bottledDrinkCategories, inferCaseSize, inferContainerMl, parForSite, productLabel, productUnitLabel, stockCategories, suggestedOrderQuantity, type StockCategory, type StockCount } from "@/lib/cellar-data";
import { dateLabel, downloadCsv, money } from "@/lib/cellar-utils";
import { productsForSiteCount } from "@/lib/cellar-count-products";
import { toast } from "sonner";

const categories = stockCategories;

function formatCountQuantity(quantity: number, unit: string): string {
  return unit === "case" ? quantity.toFixed(2) : formatQuantity(quantity);
}

function caseBottleBreakdown(quantity: number, caseSize: number, unit: string) {
  const bottles = Math.max(0, Math.round(quantity * (unit === "case" ? caseSize : 1)));
  return { cases: Math.floor(bottles / caseSize), bottles: bottles % caseSize };
}

function caseBottleQuantity(cases: number, bottles: number, caseSize: number, unit: string) {
  const containers = Math.max(0, Math.round(cases)) * caseSize + Math.max(0, Math.round(bottles));
  return unit === "case" ? containers / caseSize : containers;
}

export default function StockTakeView() {
  const { data, siteId, role, canDo, addCount, updateCount, completeCount, deleteCount, allowedSiteIds, memberName } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const [deleteTarget, setDeleteTarget] = useState<StockCount | null>(null);
  const [kegSize, setKegSize] = useState("all");
  const [activeId, setActiveId] = useState(data.counts[0]?.id ?? "");
  const [createOpen, setCreateOpen] = useState(false);
  const [countType, setCountType] = useState<"Full" | "Spot" | "Order check">("Full");
  const [countSite, setCountSite] = useState(siteId === "group" ? allowedSiteIds[0] ?? "" : siteId);
  const [countCategory, setCountCategory] = useState<StockCategory>("Draught");
  const canTake = canDo("stock-take");
  const visibleCounts = data.counts.filter((count) => allowedSiteIds.includes(count.siteId) && (siteId === "group" || count.siteId === siteId));
  const selectedCount = visibleCounts.find((count) => count.id === activeId) ?? visibleCounts[0];
  const countProducts = selectedCount ? data.products.filter((product) => !product.recipeId && selectedCount.quantities[product.id] !== undefined) : [];
  const draughtSizes = [...new Set(countProducts.filter((product) => product.category === "Draught").map((product) => product.pack))].sort();
  const visibleCountProducts = kegSize === "all" ? countProducts : countProducts.filter((product) => product.category === "Draught" && product.pack === kegSize);
  const orderLines = selectedCount ? countProducts.flatMap((product) => {
    const onHand = selectedCount.quantities[product.id] ?? 0;
    const par = parForSite(product, selectedCount.siteId);
    const suggestedOrder = suggestedOrderQuantity(product, onHand, par);
    return suggestedOrder > 0 ? [{ product, onHand, par, suggestedOrder }] : [];
  }) : [];
  const result = useMemo(() => {
    if (!selectedCount) return { varianceUnits: 0, value: 0, missing: 0, accurate: 0 };
    return countProducts.reduce((summary, product) => {
      const variance = (selectedCount.quantities[product.id] ?? 0) - (selectedCount.expected[product.id] ?? 0);
      return { varianceUnits: summary.varianceUnits + variance, value: summary.value + variance * product.cost, missing: summary.missing + (variance < 0 ? 1 : 0), accurate: summary.accurate + (variance === 0 ? 1 : 0) };
    }, { varianceUnits: 0, value: 0, missing: 0, accurate: 0 });
  }, [selectedCount, countProducts]);

  const startCount = () => {
    if (!allowedSiteIds.includes(countSite) || !sites.some((site) => site.id === countSite)) { toast.error("Choose an assigned pub before starting a count."); return; }
    const chosen = productsForSiteCount(data.products, data.suppliers, countSite, countType === "Spot" ? countCategory : undefined);
    if (!chosen.length) { toast.error("No products to count for this pub", { description: "Assign an active supplier to this pub and add its products first, or choose another category." }); return; }
    const quantities = Object.fromEntries(chosen.map((product) => [product.id, product.stock[countSite] ?? 0]));
    const next: StockCount = {
      id: `count-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      siteId: countSite,
      takenBy: memberName,
      type: countType,
      status: "In progress",
      quantities,
      expected: { ...quantities },
    };
    addCount(next);
    setActiveId(next.id);
    setKegSize("all");
    setCreateOpen(false);
    toast.success(`${countType} stock take started`, { description: `${chosen.length} products ready to count at ${siteName(countSite)}.` });
  };

  const changeQuantity = (productId: string, quantity: number) => {
    if (!selectedCount || selectedCount.status !== "In progress") return;
    updateCount({ ...selectedCount, quantities: { ...selectedCount.quantities, [productId]: quantity } });
  };

  const saveProgress = () => {
    if (selectedCount) {
      updateCount(selectedCount);
      toast.success("Count saved", { description: "Your count is saved for your team." });
    }
  };

  const finishCount = () => {
    if (!selectedCount) return;
    completeCount(selectedCount);
    toast.success("Stock take complete", { description: "The counted closing quantities now match the stock ledger." });
  };

  const exportCount = () => {
    if (!selectedCount) return;
    downloadCsv(`stock-take-${selectedCount.date}.csv`, [["Product", "Category", "Expected", "Counted", "Variance", "Value impact", "Unit"], ...countProducts.map((product) => {
      const expected = selectedCount.expected[product.id] ?? 0;
      const counted = selectedCount.quantities[product.id] ?? 0;
      return [productLabel(product), product.category, expected, counted, counted - expected, ((counted - expected) * product.cost).toFixed(2), productUnitLabel(product)];
    })]);
  };

  const exportOrderList = () => {
    if (!selectedCount || orderLines.length === 0) return;
    downloadCsv(`cellarbook-order-${selectedCount.siteId}-${selectedCount.date}.csv`, [
      ["Product", "Pack / size", "Supplier", "On hand", "Par level", "Suggested order", "Unit"],
      ...orderLines.map(({ product, onHand, par, suggestedOrder }) => [
        productLabel(product),
        product.pack,
        data.suppliers.find((supplier) => supplier.id === product.supplierId)?.name ?? "Unknown supplier",
        onHand,
        par,
        suggestedOrder,
        productUnitLabel(product),
      ]),
    ]);
  };

  if (!canTake) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><LockKeyhole size={20} /></span><h2 className="mt-4 font-heading text-2xl">Stock takes are locked for this role</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Stock Takers, Site Managers and Group Admins can open or complete a count. Your current role can still view the ledger.</p></div></section>;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Count and order</p><p className="mt-1 max-w-[63ch] text-sm leading-6 text-muted-foreground">Record what’s on hand, compare it with each product’s par level, and export a suggested order. Completing a count updates this pub’s stock.</p></div><div className="flex flex-wrap gap-2">{role === "Group Admin" && selectedCount && <Button variant="outline" className="h-9 gap-2 text-destructive" onClick={() => setDeleteTarget(selectedCount)}><Trash2 size={15} /> Delete stocktake</Button>}<Button variant="outline" className="h-9 gap-2" onClick={exportCount} disabled={!selectedCount}><Download size={15} /> Export report</Button><Button variant="outline" className="h-9 gap-2" onClick={exportOrderList} disabled={!selectedCount || orderLines.length === 0}><ShoppingCart size={15} /> Export order list</Button><Button className="h-9 gap-2" onClick={() => { setCountSite(siteId === "group" ? allowedSiteIds[0] ?? "" : siteId); setCreateOpen(true); }}><Plus size={15} /> New stock take</Button></div></section>

      {visibleCounts.length > 0 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Saved stock takes">{visibleCounts.map((count) => <button key={count.id} type="button" onClick={() => { setActiveId(count.id); setKegSize("all"); }} className={`flex min-w-[180px] items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors ${selectedCount?.id === count.id ? "border-primary/35 bg-accent/35" : "border-border bg-card hover:bg-muted/50"}`}><span className="grid size-8 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><ClipboardCheck size={16} /></span><span className="min-w-0"><span className="block truncate text-xs font-semibold">{siteName(count.siteId)}</span><span className="block truncate text-[10px] text-muted-foreground">{dateLabel(count.date)} · {count.type}</span></span><span className={`ml-auto shrink-0 rounded-sm px-1.5 py-1 text-[9px] font-semibold ${count.status === "Complete" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{count.status}</span></button>)}</div>}

      {!selectedCount ? <div className="grid min-h-72 place-items-center rounded-md border border-dashed border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><ClipboardCheck size={20} /></span><h2 className="mt-3 font-heading text-2xl">No counts yet</h2><p className="mt-1 text-sm text-muted-foreground">Start a full count or check a single product category.</p><Button className="mt-4 gap-2" onClick={() => { setCountSite(siteId === "group" ? allowedSiteIds[0] ?? "" : siteId); setCreateOpen(true); }}><Plus size={15} /> Start the first count</Button></div></div> : <>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Counted lines</p><p className="mt-2 font-heading text-3xl tabular-nums">{countProducts.length}</p><p className="mt-1 text-[10px] text-muted-foreground">{selectedCount.type} count · {siteName(selectedCount.siteId)}</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Variance</p><p className={`mt-2 font-heading text-3xl tabular-nums ${result.varianceUnits < 0 ? "text-warning" : result.varianceUnits > 0 ? "text-success" : ""}`}>{result.varianceUnits > 0 ? "+" : ""}{formatQuantity(result.varianceUnits)} <span className="text-sm">units</span></p><p className="mt-1 text-[10px] text-muted-foreground">Net difference from expected</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Value impact</p><p className="mt-2 font-heading text-3xl tabular-nums">{money(result.value)}</p><p className="mt-1 text-[10px] text-muted-foreground">At latest catalogue cost</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Lines to investigate</p><p className="mt-2 font-heading text-3xl tabular-nums">{countProducts.length - result.accurate}</p><p className="mt-1 text-[10px] text-muted-foreground">{selectedCount.status === "Complete" ? "Reported variances" : "Current count variances"}</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Products below par</p><p className="mt-2 font-heading text-3xl tabular-nums">{orderLines.length}</p><p className="mt-1 text-[10px] text-muted-foreground">Shortfalls ready for an order list</p></article>
        </section>

        <section className="overflow-hidden rounded-md border border-border bg-card">
          <div className="flex flex-col gap-2 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">{selectedCount.status === "Complete" ? "Variance report" : "Live count sheet"}</p><h3 className="mt-1 font-heading text-[22px]">{siteName(selectedCount.siteId)} · {selectedCount.type} count</h3></div><p className="text-xs text-muted-foreground">{dateLabel(selectedCount.date)} <span className="mx-1">·</span> by {selectedCount.takenBy}</p></div>
          <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">Zero count boxes are blank for easier entry; blank saves as zero. Cases are displayed to two decimal places. Saved counts retain their original product lines; start a new count after supplier assignments change.</p>
          {draughtSizes.length > 0 && <div className="space-y-2 border-b border-border p-4">
            <Label htmlFor="count-keg-size">Keg / cask size to count</Label>
            <Select value={kegSize} onValueChange={(value) => value && setKegSize(value)}><SelectTrigger id="count-keg-size" className="w-full sm:max-w-sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All products · both keg sizes</SelectItem>{draughtSizes.map((size) => <SelectItem key={size} value={size}>{size} only</SelectItem>)}</SelectContent></Select>
            <p className="text-xs leading-5 text-muted-foreground">Enter the number of kegs for the selected size, not litres. Switch between 30L and 50L to count both. Hidden rows keep their quantities; totals, exports and completion still include the entire count. If a size is missing, add it in Products and start a new count.</p>
          </div>}
          <div className="divide-y divide-border">
            {categories.filter((category) => visibleCountProducts.some((product) => product.category === category)).map((category) => <div key={category}><div className="bg-muted/40 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-primary">{category}</div>{visibleCountProducts.filter((product) => product.category === category).map((product) => {
              const expected = selectedCount.expected[product.id] ?? 0;
              const counted = selectedCount.quantities[product.id] ?? 0;
              const variance = counted - expected;
              const impact = variance * product.cost;
              const par = parForSite(product, selectedCount.siteId);
              const suggestedOrder = suggestedOrderQuantity(product, counted, par);
              const isContainerProduct = bottledDrinkCategories.includes(product.category) || product.category === "Spirits" || product.category === "Wine" || (product.category === "Soft Drinks" && product.unit !== "litre");
              const containerMl = isContainerProduct ? product.containerMl ?? inferContainerMl(product.pack) : undefined;
              const caseSize = containerMl ? product.bottlesPerCase ?? inferCaseSize(product.pack) : undefined;
              const caseBreakdown = caseSize && caseSize > 0 ? caseBottleBreakdown(counted, caseSize, product.unit) : null;
              const updateCaseCount = (cases: number, bottles: number) => caseSize && changeQuantity(product.id, caseBottleQuantity(cases, bottles, caseSize, product.unit));
              const packagingDescription = containerMl ? `${containerMl} ml per container${caseSize ? ` · ${caseSize} per case` : ""}` : product.pack;
              return <div key={product.id} className="grid grid-cols-[minmax(0,1fr)_50px_112px] items-center gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_72px_112px_110px_108px_100px] sm:px-5">
                <span className="min-w-0"><span className="block truncate text-xs font-semibold">{productLabel(product)}</span><span className="block truncate text-[10px] text-muted-foreground">{packagingDescription} · par {par} {productUnitLabel(product)}</span></span>
                <span className="text-right text-xs tabular-nums sm:text-center"><span className="block text-[9px] text-muted-foreground sm:hidden">Expected</span>{formatCountQuantity(expected, product.unit)}</span>
                <div className="min-w-0"><span className="mb-1 block text-right text-[9px] text-muted-foreground sm:hidden">Counted</span>{caseBreakdown && caseSize ? <><div className="grid grid-cols-2 gap-1"><label className="min-w-0 text-center"><span className="mb-0.5 block text-[8px] text-muted-foreground">Cases</span>{selectedCount.status === "In progress" ? <Input type="number" min="0" step="1" value={caseBreakdown.cases === 0 ? "" : caseBreakdown.cases} aria-label={`Counted cases for ${productLabel(product)}`} onChange={(event) => updateCaseCount(Number(event.target.value), caseBreakdown.bottles)} className="h-8 px-1 text-center text-xs tabular-nums" /> : <span className="block py-1.5 text-xs font-semibold tabular-nums">{caseBreakdown.cases}</span>}</label><label className="min-w-0 text-center"><span className="mb-0.5 block text-[8px] text-muted-foreground">Loose</span>{selectedCount.status === "In progress" ? <Input type="number" min="0" step="1" value={caseBreakdown.bottles === 0 ? "" : caseBreakdown.bottles} aria-label={`Counted loose containers for ${productLabel(product)}`} onChange={(event) => updateCaseCount(caseBreakdown.cases, Number(event.target.value))} className="h-8 px-1 text-center text-xs tabular-nums" /> : <span className="block py-1.5 text-xs font-semibold tabular-nums">{caseBreakdown.bottles}</span>}</label></div><span className="mt-1 block text-right text-[9px] tabular-nums text-muted-foreground">{caseBreakdown.cases * caseSize + caseBreakdown.bottles} containers total{product.unit === "case" ? ` · ${formatCountQuantity(counted, "case")} cases` : ""}</span></> : selectedCount.status === "In progress" ? <Input type="number" min="0" step="0.1" value={counted === 0 ? "" : counted} aria-label={`Counted quantity for ${productLabel(product)}`} onChange={(event) => changeQuantity(product.id, Number(event.target.value))} className="h-8 px-2 text-right text-xs tabular-nums sm:text-center" /> : <span className="block text-right text-xs font-semibold tabular-nums sm:text-center">{formatCountQuantity(counted, product.unit)}</span>}</div>
                <span className={`hidden text-right text-xs font-semibold tabular-nums sm:block ${variance < 0 ? "text-warning" : variance > 0 ? "text-success" : "text-muted-foreground"}`}>{variance > 0 ? "+" : ""}{formatCountQuantity(variance, product.unit)} <span className="font-normal">{productUnitLabel(product)}</span></span>
                <span className={`hidden text-right text-xs tabular-nums sm:block ${impact < 0 ? "text-warning" : impact > 0 ? "text-success" : "text-muted-foreground"}`}>{money(impact)}</span>
                <span className={`hidden text-right text-xs font-semibold tabular-nums sm:block ${suggestedOrder > 0 ? "text-warning" : "text-muted-foreground"}`}><span className="mb-1 block text-[9px] font-normal text-muted-foreground">To order</span>{suggestedOrder > 0 ? `${formatCountQuantity(suggestedOrder, product.unit)} ${productUnitLabel(product)}` : "—"}</span>
                <div className="col-span-full -mt-1 flex flex-wrap justify-end gap-x-4 gap-y-1 text-[10px] sm:hidden"><span className={variance < 0 ? "text-warning" : variance > 0 ? "text-success" : "text-muted-foreground"}>Variance {variance > 0 ? "+" : ""}{formatCountQuantity(variance, product.unit)} {productUnitLabel(product)}</span><span className={impact < 0 ? "text-warning" : impact > 0 ? "text-success" : "text-muted-foreground"}>Value {money(impact)}</span><span className={suggestedOrder > 0 ? "font-semibold text-warning" : "text-muted-foreground"}>To order {formatCountQuantity(suggestedOrder, product.unit)} {productUnitLabel(product)}</span></div>
              </div>;
            })}</div>)}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/25 px-4 py-3 sm:px-5"><span className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-warning" /> Suggested order fills counted stock up to par</span>{selectedCount.status === "In progress" ? <div className="flex gap-2"><Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={saveProgress}><Save size={14} /> Save progress</Button><Button size="sm" className="h-8 gap-1.5" onClick={finishCount}><CheckCircle2 size={14} /> Complete count</Button></div> : <span className="flex items-center gap-1.5 text-xs font-semibold text-success"><CheckCircle2 size={14} /> Count complete · ledger reconciled</span>}</div>
        </section>
        {selectedCount.status === "In progress" && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><AlertTriangle size={13} className="text-warning" /> Completing this count updates the closing balance for each counted product at {siteName(selectedCount.siteId)}.</p>}
      </>}

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this stocktake?</AlertDialogTitle><AlertDialogDescription>{deleteTarget ? `${siteName(deleteTarget.siteId)} · ${dateLabel(deleteTarget.date)} · ${deleteTarget.type} · ${deleteTarget.status}. ` : ""}This permanently removes the saved count and its report. Current product stock, costs and par levels stay unchanged. Deleting a completed count does not reverse its previous stock adjustment. You can export the report before deleting.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep stocktake</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => {
        if (!deleteTarget) return;
        if (deleteCount(deleteTarget.id)) {
          if (activeId === deleteTarget.id) setActiveId("");
          setKegSize("all");
          toast.success("Stocktake deletion queued", { description: "Current stock is unchanged. Wait for Saved before leaving." });
        } else toast.error("Only a Group Admin can delete an existing stocktake.");
        setDeleteTarget(null);
      }}>Delete report only</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogContent className="max-w-md"><DialogHeader><DialogTitle className="font-heading text-2xl">Start a stock take</DialogTitle><DialogDescription>Choose a pub and count type. Only products from active suppliers connected to the selected pub are included. An order check covers those products and shows how many are needed to reach par.</DialogDescription></DialogHeader><div className="space-y-4"><div className="space-y-1.5"><Label htmlFor="count-site">Pub site</Label><Select value={countSite} onValueChange={(value) => value && setCountSite(value)}><SelectTrigger id="count-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{sites.filter((site) => allowedSiteIds.includes(site.id) && (siteId === "group" || site.id === siteId)).map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="count-type">Count type</Label><Select value={countType} onValueChange={(value) => value && setCountType(value as "Full" | "Spot" | "Order check")}><SelectTrigger id="count-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Full">Full stock count</SelectItem><SelectItem value="Spot">Spot count</SelectItem><SelectItem value="Order check">Quick order check</SelectItem></SelectContent></Select></div>{countType === "Spot" && <div className="space-y-1.5"><Label htmlFor="count-category">Category</Label><Select value={countCategory} onValueChange={(value) => value && setCountCategory(value as StockCategory)}><SelectTrigger id="count-category" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>}</div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button onClick={startCount} className="gap-2"><Plus size={15} /> Start count</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
