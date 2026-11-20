"use client";

import SiteParLevels from "@/components/cellar-book/SiteParLevels";

import StockCountReview from "@/components/cellar-book/StockCountReview";
import StockCountOrders from "@/components/cellar-book/StockCountOrders";
import StockCountHistory from "@/components/cellar-book/StockCountHistory";
import { areaChecked, countAreas, countOrders, markCountChecked, productChecked, recordCountQuantity, uncheckedCountCells } from "@/lib/cellar-count-progress";
import { includedCountEntries, matchesCountSearch } from "@/lib/cellar-count-range";
import { countLocationApplies, addCountLocation, freshCountLocations } from "@/lib/cellar-count-locations";
import UnlistedCountItems from "@/components/cellar-book/UnlistedCountItems";
import { pendingCountItems } from "@/lib/cellar-unlisted-count";
import StockCountComparison from "@/components/cellar-book/StockCountComparison";
import { freshCountValues } from "@/lib/cellar-count-comparison";
import StockCountSizeGroup from "@/components/cellar-book/StockCountSizeGroup";
import DraughtCountInput from "@/components/cellar-book/DraughtCountInput";
import SpiritCountInput from "@/components/cellar-book/SpiritCountInput";
import { productSizeGroups } from "@/lib/cellar-product-sizes";
import { draughtCountBreakdown, draughtPackGallons } from "@/lib/cellar-draught-count";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import ProductServingCosts from "@/components/cellar-book/ProductServingCosts";
import { productCategoryLabel } from "@/lib/cellar-draught-types";
import { countSupplierSections } from "@/lib/cellar-count-sections";
import { productsForSiteCount } from "@/lib/cellar-count-products";
import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useState } from "react";
import { Download, LockKeyhole, Plus, Save, ClipboardCheck, CheckCircle2, AlertTriangle, ShoppingCart, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { bottledDrinkCategories, inferCaseSize, inferContainerMl, parForSite, productLabel, productUnitLabel, stockCategories, suggestedOrderQuantity, type StockCategory, type StockCount } from "@/lib/cellar-data";
import { dateLabel, downloadCsv, money } from "@/lib/cellar-utils";
import { toast } from "sonner";

const categories = stockCategories;

function caseBottleBreakdown(quantity: number, caseSize: number, unit: string) {
  const bottles = Math.max(0, Math.round(quantity * (unit === "case" ? caseSize : 1)));
  return { cases: Math.floor(bottles / caseSize), bottles: bottles % caseSize };
}

function caseBottleQuantity(cases: number, bottles: number, caseSize: number, unit: string) {
  const containers = Math.max(0, Math.round(cases)) * caseSize + Math.max(0, Math.round(bottles));
  return unit === "case" ? containers / caseSize : containers;
}

export default function StockTakeView() {
  const { data, siteId, role, canDo, addCount, updateCount, completeCount, deleteCount, setStockCountProductSold, allowedSiteIds, memberName, groupId, saveStatus, flushSave } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const [activeId, setActiveId] = useState(data.counts.find((count) => count.status === "In progress" && allowedSiteIds.includes(count.siteId))?.id ?? data.counts[0]?.id ?? "");
  const [areaChoice, setAreaChoice] = useState({ countId: "", id: "" });
  const [newAreaName, setNewAreaName] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [countType, setCountType] = useState<"Full" | "Spot" | "Order check">("Full");
  const [countSite, setCountSite] = useState(siteId === "group" ? allowedSiteIds[0] ?? "" : siteId);
  const [countCategory, setCountCategory] = useState<StockCategory>("Draught");
  const [search, setSearch] = useState("");
  const [removeProductId, setRemoveProductId] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [focusId, setFocusId] = useState("");
  const canTake = canDo("stock-take");
  const visibleCounts = data.counts.filter((count) => allowedSiteIds.includes(count.siteId));
  const selectedCount = visibleCounts.find((count) => count.id === activeId) ?? visibleCounts[0];
  const activeAreaId = selectedCount && areaChoice.countId === selectedCount.id ? areaChoice.id : selectedCount?.locations?.[0]?.id ?? "total";
  const activeArea = selectedCount?.locations?.find((area) => area.id === activeAreaId);
  const countReadOnly = selectedCount?.status !== "In progress" || Boolean(selectedCount?.locations && !activeArea);
  const addArea = () => {
    if (!selectedCount) return;
    const id = crypto.randomUUID();
    const next = addCountLocation(selectedCount, newAreaName, id);
    if (!next) { toast.error("Use a unique location name (1–60 characters), up to 20 locations."); return; }
    updateCount(next);
    setAreaChoice({ countId: next.id, id });
    setNewAreaName("");
  };
  const countProducts = selectedCount ? data.products.filter((product) => !product.recipeId && selectedCount.quantities[product.id] !== undefined && !selectedCount.excludedProductIds?.includes(product.id)) : [];
  const areaProducts = countProducts.filter((product) => !activeArea || countLocationApplies(selectedCount, product.id, activeArea.id));
  const visibleProducts = areaProducts.filter((product) => matchesCountSearch(product, search, data.suppliers.find((supplier) => supplier.id === product.supplierId)?.name) && (categoryFilter === "all" || productCategoryLabel(product) === categoryFilter));
  const selectedSite = sites.find((site) => site.id === selectedCount?.siteId);
  const removedIds = new Set([...(selectedSite?.stockCountExcludedProductIds ?? []), ...(selectedCount?.excludedProductIds ?? [])]);
  const removedProducts = data.products.filter((product) => removedIds.has(product.id) && matchesCountSearch(product, search, data.suppliers.find((supplier) => supplier.id === product.supplierId)?.name));
  const removeProduct = data.products.find((product) => product.id === removeProductId);
  const orderLines = selectedCount ? countOrders(selectedCount, countProducts, data.suppliers) : [];
  const unchecked = selectedCount ? uncheckedCountCells(selectedCount) : [];
  const totalCells = selectedCount ? countAreas(selectedCount).reduce((sum, area) => sum + includedCountEntries(selectedCount).filter(([id]) => countLocationApplies(selectedCount, id, area.id)).length, 0) : 0;
  const locateProduct = (productId: string, areaId?: string) => {
    if (!selectedCount) return;
    setSearch(""); setCategoryFilter("all"); setFocusId(""); requestAnimationFrame(() => setFocusId(productId)); setReviewOpen(false);
    if (areaId) setAreaChoice({ countId: selectedCount.id, id: areaId });
  };
  useEffect(() => {
    if (!focusId) return;
    const row = document.getElementById(`count-product-${focusId}`);
    row?.scrollIntoView({ behavior: "smooth", block: "center" });
    row?.querySelector<HTMLInputElement>("input:not([readonly])")?.focus({ preventScroll: true });
  }, [focusId, activeAreaId, selectedCount?.id]);
  const nextUnchecked = () => {
    if (!selectedCount || countReadOnly) return;
    const start = visibleProducts.findIndex((product) => product.id === focusId);
    const ordered = [...visibleProducts.slice(start + 1), ...visibleProducts.slice(0, start + 1)];
    const next = ordered.find((product) => !areaChecked(selectedCount, product.id, activeAreaId));
    if (next) { setFocusId(""); requestAnimationFrame(() => setFocusId(next.id)); }
    else toast.success("Every product in these results is checked for this location.");
  };
  const result = (() => {
    if (!selectedCount) return { varianceUnits: 0, value: 0, missing: 0, accurate: 0 };
    return countProducts.filter((product) => productChecked(selectedCount, product.id)).reduce((summary, product) => {
      const variance = (selectedCount.quantities[product.id] ?? 0) - (selectedCount.expected[product.id] ?? 0);
      return { varianceUnits: summary.varianceUnits + variance, value: summary.value + variance * product.cost, missing: summary.missing + (variance < 0 ? 1 : 0), accurate: summary.accurate + (variance === 0 ? 1 : 0) };
    }, { varianceUnits: 0, value: 0, missing: 0, accurate: 0 });
  })();

  const startCount = () => {
    if (!allowedSiteIds.includes(countSite)) { toast.error("Choose a pub assigned to you."); return; }
    const chosen = productsForSiteCount(data.products, data.suppliers, countSite, countType === "Spot" ? countCategory : undefined, sites.find((site) => site.id === countSite)?.stockCountExcludedProductIds);
    const { quantities, expected } = freshCountValues(chosen, countSite);
    const locations = freshCountLocations(data.counts.find((count) => count.siteId === countSite && count.locations?.length));
    if (!locations.some((area) => area.name.trim().toLowerCase() === "cellar")) locations.unshift({ id: "draught-cellar", name: "Cellar", quantities: {} });
    const next: StockCount = {
      id: `count-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      siteId: countSite,
      takenBy: memberName,
      type: countType,
      status: "In progress",
      progress: {},
      quantities,
      expected,
      locations,
      cellarAreaId: locations.find((area) => area.name.trim().toLowerCase() === "cellar")!.id,
      cellarOnlyProductIds: chosen.filter((product) => product.category === "Draught").map((product) => product.id),
    };
    addCount(next);
    setActiveId(next.id);
    setCreateOpen(false);
    toast.success(`${countType} stock take started`, { description: chosen.length ? `${chosen.length} blank counts ready at ${siteName(countSite)}. Expected stock is retained for variance checks.` : "Empty count ready. Add unlisted products below; a Group Admin must set up their supplier and price before completion." });
  };

  const changeQuantity = (productId: string, quantity: number, checked = true) => {
    if (!selectedCount || selectedCount.status !== "In progress") return;
    updateCount(recordCountQuantity(selectedCount, activeAreaId, productId, quantity, checked));
  };

  const saveProgress = async () => {
    if (!selectedCount) return;
    if (await flushSave()) toast.success("Count saved", { description: "You can return to this unfinished count from Saved stock takes." });
    else toast.error("Count not saved yet", { description: "Your edits are still here. Use Retry save and keep this page open." });
  };

  const finishCount = () => { if (selectedCount) setReviewOpen(true); };

  const exportPdf = async (blank: boolean) => {
    if (!selectedCount || !allowedSiteIds.includes(selectedCount.siteId)) return;
    if (pendingCountItems(selectedCount).length) { toast.error("Finish unlisted product setup before exporting the count."); return; }
    try {
      const { downloadStockCountPdf } = await import("@/lib/cellar-count-pdf");
      downloadStockCountPdf({ count: selectedCount, products: countProducts, suppliers: data.suppliers, siteName: siteName(selectedCount.siteId), blank });
    } catch {
      toast.error("The stock count PDF couldn’t be downloaded. Please try again.");
    }
  };

  const exportCount = () => {
    if (!selectedCount) return;
    if (pendingCountItems(selectedCount).length) { toast.error("Finish unlisted product setup before exporting the count."); return; }
    downloadCsv(`stock-take-${selectedCount.date}.csv`, [["Supplier", "Product", "Pack / size", "Category", "Expected", "Counted", "Variance", "Value impact", "Unit", "Full kegs / casks", "Part-used UK gallons", ...(selectedCount.locations ?? []).map((area) => area.name)], ...countSupplierSections(countProducts, data.suppliers).flatMap((supplier) => supplier.categories.flatMap((section) => section.products)).map((product) => {
      const expected = selectedCount.expected[product.id] ?? 0;
      const counted = selectedCount.quantities[product.id] ?? 0;
      const capacity = draughtPackGallons(product);
      const checked = productChecked(selectedCount, product.id);
      const breakdown = capacity && checked ? draughtCountBreakdown(counted, capacity) : null;
      return [data.suppliers.find((supplier) => supplier.id === product.supplierId)?.name ?? "Unknown supplier", productLabel(product), product.pack, productCategoryLabel(product), expected, checked ? counted : "Not checked", checked ? counted - expected : "Not checked", checked ? ((counted - expected) * product.cost).toFixed(2) : "Not checked", productUnitLabel(product), breakdown?.full ?? "", breakdown?.gallons ?? "", ...(selectedCount.locations ?? []).map((area) => !countLocationApplies(selectedCount, product.id, area.id) ? "Not applicable" : areaChecked(selectedCount, product.id, area.id) ? area.quantities[product.id] ?? 0 : "Not checked")];
    })]);
  };

  const exportOrderList = () => {
    if (!selectedCount || orderLines.length === 0) return;
    if (pendingCountItems(selectedCount).length) { toast.error("Finish unlisted product setup before exporting orders."); return; }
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
      <SiteParLevels />
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Count and order</p><p className="mt-1 text-xs text-muted-foreground">Counts autosave as you work. Switching tabs triggers a save; links within CellarBook wait for Saved. Return using Saved stock takes to resume an unfinished count. If saving fails, keep this page open and retry. Closing the browser or losing connection before Saved cannot guarantee a save. Completed sheets expire after 12 calendar months; unfinished sheets are retained.</p><p className="mt-1 max-w-[63ch] text-sm leading-6 text-muted-foreground">Record what’s on hand, compare it with each product’s par level, and export a suggested order. Completing a count updates this pub’s stock. New sheets start not checked, not at zero. Enter a quantity or explicitly confirm zero in every location. Expected stock is retained separately. Clearing an input makes it not checked; it cannot silently post zero. Sheets are grouped by supplier, then category, with each keg size counted separately. Existing sheets keep their original lines; start a new count after supplier assignments change.</p></div><div className="flex flex-wrap gap-2">{role === "Group Admin" && selectedCount && <Button variant="outline" className="h-9 gap-2 text-destructive" onClick={() => setDeleteOpen(true)}><Trash2 size={15} /> Delete stocktake</Button>}<Button variant="outline" className="h-9 gap-2" onClick={exportCount} disabled={!selectedCount}><Download size={15} /> Export CSV</Button><Button variant="outline" className="h-9 gap-2" onClick={() => void exportPdf(false)} disabled={!selectedCount}><Download size={15} /> Download PDF</Button><Button variant="outline" className="h-9 gap-2" onClick={() => void exportPdf(true)} disabled={!selectedCount}><Download size={15} /> Blank count sheet PDF</Button><Button variant="outline" className="h-9 gap-2" onClick={exportOrderList} disabled={!selectedCount || orderLines.length === 0}><ShoppingCart size={15} /> Export order list</Button><Button className="h-9 gap-2" onClick={() => setCreateOpen(true)}><Plus size={15} /> New stock take</Button></div></section>

      {visibleCounts.length > 0 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Saved stock takes">{visibleCounts.map((count) => <button key={count.id} type="button" onClick={() => setActiveId(count.id)} className={`flex min-w-[180px] items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors ${selectedCount?.id === count.id ? "border-primary/35 bg-accent/35" : "border-border bg-card hover:bg-muted/50"}`}><span className="grid size-8 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><ClipboardCheck size={16} /></span><span className="min-w-0"><span className="block truncate text-xs font-semibold">{siteName(count.siteId)}</span><span className="block truncate text-[10px] text-muted-foreground">{dateLabel(count.date)} · {count.type}</span></span><span className={`ml-auto shrink-0 rounded-sm px-1.5 py-1 text-[9px] font-semibold ${count.status === "Complete" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{count.status}</span></button>)}</div>}

      {!selectedCount ? <div className="grid min-h-72 place-items-center rounded-md border border-dashed border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><ClipboardCheck size={20} /></span><h2 className="mt-3 font-heading text-2xl">No counts yet</h2><p className="mt-1 text-sm text-muted-foreground">Start a full count or check a single product category.</p><Button className="mt-4 gap-2" onClick={() => setCreateOpen(true)}><Plus size={15} /> Start the first count</Button></div></div> : <>
        <section aria-label="Stock locations" className="space-y-3 rounded-md border border-border bg-card p-4">
          <div className="space-y-1"><h2 className="text-sm font-semibold">Stock locations</h2><p className="text-xs text-muted-foreground">New sheets count draught in Cellar only; spirits, wine and soft drinks appear in both Cellar and Bar. Supplier headings follow the products shown in each area. Cellar + Bar + other locations = pub stock. Count each item only once; moving it between areas is not new stock. Totals, variance and orders use all locations. Completing the sheet updates the pub ledger.</p></div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-1 sm:w-64"><Label htmlFor="count-area">Counting location</Label><Select value={activeAreaId} onValueChange={(id) => { if (id) { setAreaChoice({ countId: selectedCount.id, id }); setCategoryFilter("all"); } }}><SelectTrigger id="count-area" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(selectedCount.locations ?? []).map((area) => <SelectItem key={area.id} value={area.id}>{area.name}</SelectItem>)}<SelectItem value="total">All locations · pub total</SelectItem></SelectContent></Select></div>
            {selectedCount.status === "In progress" && <div className="flex w-full items-end gap-2 sm:w-auto"><div className="min-w-0 space-y-1"><Label htmlFor="new-count-area">Another location</Label><Input id="new-count-area" maxLength={60} placeholder="e.g. Upstairs bar" value={newAreaName} onChange={(event) => setNewAreaName(event.target.value)} /></div><Button variant="outline" onClick={addArea} disabled={!newAreaName.trim()}>Add location</Button></div>}
          </div>
          {selectedCount.cellarOnlyProductIds === undefined && <p className="text-xs text-warning">Older sheet: its saved location layout and quantities are unchanged. Start a new stocktake to use Cellar-only draught counting.</p>}
          {!selectedCount.locations && <p className="text-xs text-muted-foreground">This older sheet has one combined count. Adding a location keeps that total once under “Previously counted”; only enter additional stock in the new area.</p>}
          <p className="text-xs font-semibold">{activeArea ? `Showing ${activeArea.name} counts. Pub totals include every location.` : selectedCount.locations ? "Showing combined pub totals (read only). Select a location to enter counts." : "Showing the original combined pub count."}</p>
        </section>
        <section aria-label="Counting progress" className="space-y-3 rounded-md border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Counting progress: {totalCells - unchecked.length} / {totalCells} product/location checks</h2>
          <progress className="h-3 w-full accent-primary" max={Math.max(1, totalCells)} value={totalCells - unchecked.length} aria-label="Stocktake progress" />
          <p className="text-xs text-muted-foreground">{unchecked.length} not checked. Search and category filters never hide missing checks from the final review. Zero counts must be explicitly confirmed.</p>
          {!selectedCount.progress && selectedCount.status === "In progress" && <p className="text-xs text-warning">Older sheet: saved quantities are retained, but no historic check status is assumed. Confirm each location before completing.</p>}
          <div className="flex flex-wrap gap-3">{countAreas(selectedCount).map((area) => <span key={area.id} className="text-xs">{area.name}: {countProducts.filter((product) => areaChecked(selectedCount, product.id, area.id)).length}/{countProducts.length} checked</span>)}</div>
        </section>
        <UnlistedCountItems key={selectedCount.id} count={selectedCount} onChange={updateCount} />
        <section className="space-y-3 rounded-md border border-border bg-card p-4 sm:px-5" aria-label="Find stocktake products">
          <div className="space-y-1.5"><Label htmlFor="stocktake-search">Search stocktake products</Label><Input id="stocktake-search" type="search" placeholder="Search name, flavour, size, category or supplier…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <p className="text-xs text-muted-foreground">Showing {visibleProducts.length} of {countProducts.length} included products. Search only filters the display; totals, completion and sheet exports still use every included product.</p>
          {search && <Button size="sm" variant="outline" onClick={() => setSearch("")}>Clear search</Button>}
          {selectedCount.status === "In progress" && removedIds.size > 0 && <details><summary className="cursor-pointer text-xs font-semibold">Not sold at this pub ({removedIds.size}) · restore products</summary><p className="mt-2 text-xs text-muted-foreground">Restore a product for future stocktakes. If it was removed from this sheet, its original counts return too. Other existing sheets are unchanged.</p><div className="mt-2 divide-y divide-border">{removedProducts.map((product) => <div key={product.id} className="flex items-center justify-between gap-3 py-2"><span className="text-xs">{productLabel(product)} · {product.pack}</span><Button size="sm" variant="outline" aria-label={`Restore ${productLabel(product)} · ${product.pack} at this pub`} onClick={() => { if (setStockCountProductSold(selectedCount.id, product.id, true)) toast.success("Product restored for this pub"); }}>Restore</Button></div>)}{removedProducts.length === 0 && <p className="py-2 text-xs text-muted-foreground">No removed products match your search.</p>}</div></details>}
        </section>
        <div className="cellar-count-toolbar sticky top-[76px] z-20 flex flex-wrap items-end gap-2 rounded-md border border-border bg-card p-3 shadow-sm" aria-label="Quick counting controls"><div className="min-w-40 flex-1 space-y-1"><Label htmlFor="count-category-filter">Jump to category</Label><Select value={categoryFilter} onValueChange={(value) => { if (value) { setCategoryFilter(value); document.getElementById("live-count-sheet")?.scrollIntoView({ behavior: "smooth", block: "start" }); } }}><SelectTrigger id="count-category-filter" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{[...new Set(areaProducts.map(productCategoryLabel))].map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div><Button variant="outline" disabled={countReadOnly} onClick={nextUnchecked}>Next unchecked item</Button>{selectedCount.status === "In progress" && <Button onClick={finishCount}>Review &amp; complete</Button>}</div>
        <StockCountComparison key={selectedCount.id} current={selectedCount} counts={visibleCounts} products={data.products} suppliers={data.suppliers} search={search} />
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Fully checked products</p><p className="mt-2 font-heading text-3xl tabular-nums">{formatQuantity(countProducts.filter((product) => productChecked(selectedCount, product.id)).length)}<span className="ml-1 text-sm text-muted-foreground">/ {formatQuantity(countProducts.length)}</span></p><p className="mt-1 text-[10px] text-muted-foreground">{selectedCount.type} count · {siteName(selectedCount.siteId)}</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Variance</p><p className={`mt-2 font-heading text-3xl tabular-nums ${result.varianceUnits < 0 ? "text-warning" : result.varianceUnits > 0 ? "text-success" : ""}`}>{result.varianceUnits > 0 ? "+" : ""}{formatQuantity(result.varianceUnits)} <span className="text-sm">units</span></p><p className="mt-1 text-[10px] text-muted-foreground">Net difference from expected</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Value impact</p><p className="mt-2 font-heading text-3xl tabular-nums">{money(result.value)}</p><p className="mt-1 text-[10px] text-muted-foreground">At latest catalogue cost</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Lines to investigate</p><p className="mt-2 font-heading text-3xl tabular-nums">{formatQuantity(countProducts.filter((product) => productChecked(selectedCount, product.id)).length - result.accurate)}</p><p className="mt-1 text-[10px] text-muted-foreground">{selectedCount.status === "Complete" ? "Reported variances" : "Current count variances"}</p></article>
          <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Products below par</p><p className="mt-2 font-heading text-3xl tabular-nums">{formatQuantity(orderLines.length)}</p><p className="mt-1 text-[10px] text-muted-foreground">Shortfalls ready for an order list</p></article>
        </section>

        <section id="live-count-sheet" className="scroll-mt-44 overflow-hidden rounded-md border border-border bg-card">
          <div className="flex flex-col gap-2 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">{selectedCount.status === "Complete" ? "Variance report" : "Live count sheet"}</p><h3 className="mt-1 font-heading text-[22px]">{siteName(selectedCount.siteId)} · {selectedCount.type} count</h3></div><p className="text-xs text-muted-foreground">{dateLabel(selectedCount.date)} <span className="mx-1">·</span> by {selectedCount.takenBy}</p></div>
          {visibleProducts.length === 0 && <p className="p-5 text-sm text-muted-foreground">{search.trim() ? "No products match your search. Clear the search to see the full sheet." : "No included products on this sheet. Restore a removed product or start a new stocktake after updating this pub’s range."}</p>}
          <div className="divide-y divide-border">
            {countSupplierSections(visibleProducts, data.suppliers).map((supplier) => <section key={supplier.id} aria-label={`${supplier.label} stock count`}><h4 className="border-b border-border bg-accent/35 px-4 py-3 text-sm font-semibold sm:px-5">{supplier.label}</h4>{supplier.categories.map(({ label, products }) => <div key={label}><div className="bg-muted/40 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-primary">{label}</div>{productSizeGroups(products).map((group) => <StockCountSizeGroup key={`${selectedCount.id}:${group.id}:${focusId}`} focusedId={focusId} products={group.products} quantities={selectedCount.quantities}>{(product) => {
              const draughtCapacity = draughtPackGallons(product);
              const expected = selectedCount.expected[product.id] ?? 0;
              const totalCounted = selectedCount.quantities[product.id] ?? 0;
              const counted = activeArea ? activeArea.quantities[product.id] ?? 0 : totalCounted;
              const fullyChecked = productChecked(selectedCount, product.id);
              const variance = totalCounted - expected;
              const impact = variance * product.cost;
              const par = parForSite(product, selectedCount.siteId);
              const suggestedOrder = suggestedOrderQuantity(product, totalCounted, par);
              const isContainerProduct = bottledDrinkCategories.includes(product.category) || product.category === "Spirits" || product.category === "Wine" || (product.category === "Soft Drinks" && product.unit !== "litre");
              const containerMl = isContainerProduct ? product.containerMl ?? inferContainerMl(product.pack) : undefined;
              const caseSize = containerMl ? product.bottlesPerCase ?? inferCaseSize(product.pack) : undefined;
              const spiritBottlesPerUnit = product.category === "Spirits" ? product.unit === "case" ? product.bottlesPerCase ?? inferCaseSize(product.pack) : 1 : undefined;
              const caseBreakdown = caseSize && caseSize > 0 ? caseBottleBreakdown(counted, caseSize, product.unit) : null;
              const updateCaseCount = (cases: number, bottles: number, checked: boolean) => caseSize && changeQuantity(product.id, caseBottleQuantity(cases, bottles, caseSize, product.unit), checked);
              const packagingDescription = containerMl ? `${containerMl} ml per container${caseSize ? ` · ${caseSize} per case` : ""}` : product.pack;
              return <div key={product.id} id={`count-product-${product.id}`} className="cellar-count-row scroll-mt-44 grid grid-cols-[minmax(0,1fr)_minmax(140px,1fr)] items-center gap-3 px-4 py-4 xl:grid-cols-[minmax(0,1fr)_72px_140px_110px_108px_100px] sm:px-5">
                <span className="col-span-full min-w-0 xl:col-span-1"><span className="block break-words text-sm font-semibold">{product.category === "Draught" ? product.pack : productLabel(product)}</span><span className="block truncate text-[10px] text-muted-foreground">{packagingDescription} · par {formatQuantity(par)} {productUnitLabel(product)}</span>{canDo("view-prices") && <ProductServingCosts product={product} />}</span>
                <span className="text-right text-xs tabular-nums xl:text-center"><span className="block text-[9px] text-muted-foreground xl:hidden">Expected</span>{formatQuantity(expected)}</span>
                <div className="min-w-0"><span className="mb-1 block text-right text-[9px] text-muted-foreground xl:hidden">Counted</span>{spiritBottlesPerUnit && spiritBottlesPerUnit > 0 ? <SpiritCountInput key={`${selectedCount.id}:${activeAreaId}:${product.id}`} product={product} quantity={counted} bottlesPerUnit={spiritBottlesPerUnit} readOnly={countReadOnly} onChange={(quantity, checked) => changeQuantity(product.id, quantity, checked)} /> : draughtCapacity ? <DraughtCountInput key={`${selectedCount.id}:${activeAreaId}:${product.id}`} product={product} quantity={counted} capacity={draughtCapacity} readOnly={countReadOnly} onChange={(quantity, checked) => changeQuantity(product.id, quantity, checked)} /> : caseBreakdown && caseSize ? <><div className="grid grid-cols-2 gap-1"><label className="min-w-0 text-center"><span className="mb-0.5 block text-[8px] text-muted-foreground">Cases</span>{!countReadOnly ? <Input type="number" min="0" step="1" value={caseBreakdown.cases === 0 ? "" : caseBreakdown.cases} aria-label={`Counted cases for ${productLabel(product)} · ${product.pack}`} onChange={(event) => updateCaseCount(Number(event.target.value), caseBreakdown.bottles, event.target.value !== "")} className="h-8 px-1 text-center text-xs tabular-nums" /> : <span className="block py-1.5 text-xs font-semibold tabular-nums">{formatQuantity(caseBreakdown.cases)}</span>}</label><label className="min-w-0 text-center"><span className="mb-0.5 block text-[8px] text-muted-foreground">Loose</span>{!countReadOnly ? <Input type="number" min="0" step="1" value={caseBreakdown.bottles === 0 ? "" : caseBreakdown.bottles} aria-label={`Counted loose containers for ${productLabel(product)} · ${product.pack}`} onChange={(event) => updateCaseCount(caseBreakdown.cases, Number(event.target.value), event.target.value !== "")} className="h-8 px-1 text-center text-xs tabular-nums" /> : <span className="block py-1.5 text-xs font-semibold tabular-nums">{formatQuantity(caseBreakdown.bottles)}</span>}</label></div><span className="mt-1 block text-right text-[9px] tabular-nums text-muted-foreground">{formatQuantity(caseBreakdown.cases * caseSize + caseBreakdown.bottles)} containers total</span></> : !countReadOnly ? <Input type="number" min="0" step="0.1" value={counted === 0 ? "" : counted} aria-label={`Counted quantity for ${productLabel(product)} · ${product.pack}`} onChange={(event) => changeQuantity(product.id, Number(event.target.value), event.target.value !== "")} className="h-8 px-2 text-right text-xs tabular-nums xl:text-center" /> : <span className="block text-right text-xs font-semibold tabular-nums xl:text-center">{formatQuantity(counted)}</span>}</div>
                <span className={`hidden text-right text-xs font-semibold tabular-nums xl:block ${variance < 0 ? "text-warning" : variance > 0 ? "text-success" : "text-muted-foreground"}`}>{fullyChecked && variance > 0 ? "+" : ""}{fullyChecked ? formatQuantity(variance) : "Not checked"} <span className="font-normal">{productUnitLabel(product)}</span></span>
                <span className={`hidden text-right text-xs tabular-nums xl:block ${impact < 0 ? "text-warning" : impact > 0 ? "text-success" : "text-muted-foreground"}`}>{fullyChecked ? money(impact) : "—"}</span>
                <span className={`hidden text-right text-xs font-semibold tabular-nums xl:block ${suggestedOrder > 0 ? "text-warning" : "text-muted-foreground"}`}><span className="mb-1 block text-[9px] font-normal text-muted-foreground">To order</span>{fullyChecked && suggestedOrder > 0 ? `${suggestedOrder} ${productUnitLabel(product)}` : "—"}</span>
                <div className="col-span-full flex flex-wrap items-center justify-end gap-2"><span className={`text-xs font-semibold ${productChecked(selectedCount, product.id) ? "text-success" : "text-warning"}`}>{activeArea || !selectedCount.locations ? areaChecked(selectedCount, product.id, activeAreaId) ? "Checked here" : "Not checked here" : productChecked(selectedCount, product.id) ? "All locations checked" : "Locations not checked"}</span>{!countReadOnly && <Button size="sm" variant="outline" aria-label={`Confirm count for ${productLabel(product)} · ${product.pack}`} onClick={() => updateCount(markCountChecked(selectedCount, activeAreaId, product.id, !areaChecked(selectedCount, product.id, activeAreaId)))}>{areaChecked(selectedCount, product.id, activeAreaId) ? "Mark not checked" : counted === 0 ? "Confirm zero" : "Confirm count"}</Button>}</div>
                {selectedCount.status === "In progress" && <div className="col-span-full flex justify-end"><Button variant="ghost" size="sm" className="h-auto whitespace-normal py-1 text-xs text-muted-foreground" aria-label={`Not sold at this pub: ${productLabel(product)} · ${product.pack}`} onClick={() => setRemoveProductId(product.id)}>Not sold at this pub · remove</Button></div>}
                {selectedCount.locations && <p className="col-span-full text-right text-[10px] font-semibold">Pub total: {formatQuantity(totalCounted)} {productUnitLabel(product)}{activeArea ? ` · ${activeArea.name}: ${formatQuantity(counted)}` : ""}</p>}
                <div className="col-span-full -mt-1 flex flex-wrap justify-end gap-x-4 gap-y-1 text-[10px] xl:hidden"><span className={variance < 0 ? "text-warning" : variance > 0 ? "text-success" : "text-muted-foreground"}>Variance {fullyChecked && variance > 0 ? "+" : ""}{fullyChecked ? formatQuantity(variance) : "Not checked"} {productUnitLabel(product)}</span><span className={impact < 0 ? "text-warning" : impact > 0 ? "text-success" : "text-muted-foreground"}>Value {fullyChecked ? money(impact) : "—"}</span><span className={suggestedOrder > 0 ? "font-semibold text-warning" : "text-muted-foreground"}>To order {fullyChecked ? formatQuantity(suggestedOrder) : "Not checked"} {productUnitLabel(product)}</span></div>
              </div>;
            }}</StockCountSizeGroup>)}</div>)}</section>)}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/25 px-4 py-3 sm:px-5"><span className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-warning" /> Suggested order rounds up to whole stock units to reach par</span>{selectedCount.status === "In progress" ? <div className="flex gap-2"><Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => void saveProgress()}><Save size={14} /> Save progress</Button><Button size="sm" className="h-8 gap-1.5" onClick={finishCount} disabled={pendingCountItems(selectedCount).length > 0}><CheckCircle2 size={14} /> Complete count</Button></div> : <span className="flex items-center gap-1.5 text-xs font-semibold text-success"><CheckCircle2 size={14} /> {saveStatus === "saved" ? "Count complete · saved" : "Count complete locally · waiting for save"}</span>}</div>
        </section>
        {selectedCount.status === "In progress" && <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><AlertTriangle size={13} className="text-warning" /> Completing this count updates the closing balance for each counted product at {siteName(selectedCount.siteId)}. Unchecked entries block completion. Confirm every location, item and size, including intentional zero counts.</p>}
        <StockCountOrders count={selectedCount} products={countProducts} suppliers={data.suppliers} siteName={siteName(selectedCount.siteId)} />
        <StockCountHistory key={selectedCount.id} groupId={groupId} countId={selectedCount.id} saveStatus={saveStatus} />
        <StockCountReview count={selectedCount} products={data.products} open={reviewOpen} onOpenChange={setReviewOpen} onLocate={locateProduct} onComplete={(reviewed) => { if (completeCount(reviewed)) { setReviewOpen(false); toast.success("Count completed locally", { description: "Wait for Saved before leaving; the server verifies this review and records the change history." }); } }} />
      </>}

      <AlertDialog open={Boolean(removeProductId)} onOpenChange={(open) => { if (!open) setRemoveProductId(""); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove this product from this pub’s stocktakes?</AlertDialogTitle><AlertDialogDescription>{removeProduct ? `${productLabel(removeProduct)} · ${removeProduct.pack}. ` : ""}This removes this size from the current sheet and future stocktakes at {selectedCount ? siteName(selectedCount.siteId) : "this pub"}. It will not be counted as zero, change its ledger balance, delete the shared product, or alter other pubs or existing sheets. Any entered counts are kept for undo. Use “Not sold at this pub” to restore it.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep product</AlertDialogCancel><AlertDialogAction onClick={() => { if (selectedCount && setStockCountProductSold(selectedCount.id, removeProductId, false)) { setRemoveProductId(""); toast.success("Removed from this pub’s stocktakes", { description: "Ledger balances and other pubs are unchanged." }); } }}>Remove from this pub</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this stocktake?</AlertDialogTitle><AlertDialogDescription>{selectedCount ? `${siteName(selectedCount.siteId)} · ${dateLabel(selectedCount.date)} · ${selectedCount.status}. ` : ""}This permanently removes the count sheet and its report. Stock balances will not be reversed or changed, even for completed stocktakes.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep stocktake</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { if (selectedCount && deleteCount(selectedCount.id)) { setActiveId(""); setDeleteOpen(false); toast.success("Stocktake removed", { description: "Stock balances are unchanged." }); } else toast.error("Only Group Admins can delete stocktakes for their assigned pubs."); }}>Delete stocktake</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogContent className="max-w-md"><DialogHeader><DialogTitle className="font-heading text-2xl">Start a stock take</DialogTitle><DialogDescription>Choose a pub and count type. Only products from active suppliers assigned to that pub are included. An order check shows how many of those products are needed to reach par.</DialogDescription></DialogHeader><div className="space-y-4"><div className="space-y-1.5"><Label htmlFor="count-site">Pub site</Label><Select value={countSite} onValueChange={(value) => value && setCountSite(value)}><SelectTrigger id="count-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{sites.filter((site) => allowedSiteIds.includes(site.id)).map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="count-type">Count type</Label><Select value={countType} onValueChange={(value) => value && setCountType(value as "Full" | "Spot" | "Order check")}><SelectTrigger id="count-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Full">Full stock count</SelectItem><SelectItem value="Spot">Spot count</SelectItem><SelectItem value="Order check">Quick order check</SelectItem></SelectContent></Select></div>{countType === "Spot" && <div className="space-y-1.5"><Label htmlFor="count-category">Category</Label><Select value={countCategory} onValueChange={(value) => value && setCountCategory(value as StockCategory)}><SelectTrigger id="count-category" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{categories.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}</SelectContent></Select></div>}</div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button onClick={startCount} className="gap-2"><Plus size={15} /> Start count</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
