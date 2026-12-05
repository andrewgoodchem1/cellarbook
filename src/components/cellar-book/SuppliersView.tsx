"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useMemo, useState } from "react";
import { Building2, CalendarDays, FileText, Plus, Search, TrendingUp, TriangleAlert } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, stockCategories, type StockCategory, type Supplier } from "@/lib/cellar-data";
import { dateLabel, money } from "@/lib/cellar-utils";
import CellarStatus from "@/components/cellar-book/CellarStatus";
import Link from "next/link";
import { toast } from "sonner";

const supplierCategories = stockCategories;

export default function SuppliersView() {
  const { data, role, siteId, canDo, addSupplier, updateSupplier, setSupplierArchived, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers;
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const [query, setQuery] = useState("");
  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [supplierAccount, setSupplierAccount] = useState("");
  const [supplierCategoryChoices, setSupplierCategoryChoices] = useState<StockCategory[]>(["Draught"]);
  const [supplierSiteChoices, setSupplierSiteChoices] = useState<string[]>(allowedSiteIds);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [supplierToArchive, setSupplierToArchive] = useState<Supplier | null>(null);
  const [pubFilter, setPubFilter] = useState(siteId === "group" ? "all" : siteId);
  const showPrices = canDo("view-prices");
  const canManageSuppliers = role === "Group Admin" && canDo("edit");
  const activeSiteIds = useMemo(() => pubFilter === "all"
    ? allowedSiteIds
    : allowedSiteIds.includes(pubFilter)
      ? [pubFilter]
      : siteId === "group" ? allowedSiteIds : [siteId], [allowedSiteIds, pubFilter, siteId]);
  const accounts = useMemo(() => suppliers.filter((supplier) => !supplier.archived && (supplier.sites.some((id) => activeSiteIds.includes(id)) || (canManageSuppliers && supplier.sites.length === 0)) && supplier.name.toLowerCase().includes(query.trim().toLowerCase())), [suppliers, activeSiteIds, query, canManageSuppliers]);
  const archivedSuppliers = suppliers.filter((supplier) => supplier.archived && (supplier.sites.some((id) => activeSiteIds.includes(id)) || (canManageSuppliers && supplier.sites.length === 0)));

  const archiveSupplier = () => {
    if (!supplierToArchive) return;
    if (setSupplierArchived(supplierToArchive.id, true)) {
      toast.success(`${supplierToArchive.name} removed from active suppliers.`);
      setSelectedSupplier(null);
    } else {
      toast.error("At least one active supplier must remain in the supplier book.");
    }
    setSupplierToArchive(null);
  };

  const restoreSupplier = (supplier: Supplier) => {
    if (setSupplierArchived(supplier.id, false)) toast.success(`${supplier.name} restored to active suppliers.`);
    else toast.error("Couldn’t restore this supplier.");
  };

  const openAddSupplier = () => {
    setEditingSupplier(null);
    setSupplierName("");
    setSupplierAccount("");
    setSupplierCategoryChoices(["Draught"]);
    setSupplierSiteChoices(activeSiteIds);
    setSupplierDialogOpen(true);
  };

  const editSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setSupplierName(supplier.name);
    setSupplierAccount(supplier.accountNumber === "—" ? "" : supplier.accountNumber);
    setSupplierCategoryChoices(supplier.categories);
    setSupplierSiteChoices(supplier.sites.filter((id) => allowedSiteIds.includes(id)));
    setSelectedSupplier(null);
    setSupplierDialogOpen(true);
  };

  const saveSupplier = () => {
    const name = supplierName.trim();
    const siteIds = supplierSiteChoices.filter((id) => allowedSiteIds.includes(id));
    if (!name || !supplierCategoryChoices.length || !siteIds.length) {
      toast.error("Complete the supplier details", { description: "Add a supplier name, at least one category and one pub." });
      return;
    }
    const supplier: Supplier = {
      ...(editingSupplier ?? { id: crypto.randomUUID(), spend: 0, lastDelivery: "" }),
      name,
      accountNumber: supplierAccount.trim() || "—",
      categories: supplierCategoryChoices,
      sites: siteIds,
    };
    const saved = editingSupplier ? updateSupplier(supplier) : addSupplier(supplier);
    if (!saved) {
      toast.error(editingSupplier ? "Supplier changes weren’t saved" : "Supplier wasn’t added", { description: "A supplier with that name may already exist, or its pub assignments may need checking." });
      return;
    }
    setSupplierDialogOpen(false);
    setEditingSupplier(null);
    setSupplierName("");
    setSupplierAccount("");
    setSupplierCategoryChoices(["Draught"]);
    setSupplierSiteChoices(allowedSiteIds);
    toast.success(editingSupplier ? `${name} pub assignments updated.` : `${name} added to the supplier book.`);
  };

  const statsFor = (supplier: Supplier) => {
    const docs = data.documents.filter((document) => document.supplierId === supplier.id && activeSiteIds.includes(document.siteId));
    const quarterDocs = docs.filter((document) => document.date >= "2026-10-01" && document.status === "Approved");
    const latestDelivery = docs.filter((document) => document.type === "Delivery note").sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))[0]?.deliveryDate ?? supplier.lastDelivery;
    const variance = docs.some((document) => document.lines.some((line) => {
      if (!line.productId) return false;
      const product = data.products.find((item) => item.id === line.productId);
      return product && Math.abs(line.unitCost - product.cost) / product.cost * 100 > data.threshold;
    }));
    const unmatched = docs.some((document) => document.lines.some((line) => !line.productId));
    return { docs, spend: quarterDocs.reduce((sum, document) => sum + document.total, 0), latestDelivery, alert: showPrices && variance ? "Price change above threshold" : unmatched ? "Unmatched product lines" : showPrices ? supplier.alert : undefined };
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Your supplier book</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">See who supplies each pub, when the last delivery arrived and where costs or catalogue matches need a closer look.</p></div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <div className="relative w-full sm:w-[240px]"><Search size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search suppliers" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a supplier…" className="h-9 pl-9" /></div>
          {canManageSuppliers && <Button className="h-9 shrink-0 gap-2" onClick={openAddSupplier}><Plus size={15} /> Add supplier</Button>}
        </div>
      </section>
      {allowedSiteIds.length > 1 && <div className="flex justify-end"><Select value={pubFilter} onValueChange={(value) => setPubFilter(value ?? "all")}><SelectTrigger aria-label="Filter suppliers by pub" className="h-9 w-full sm:w-52"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All pubs</SelectItem>{sites.filter((site) => allowedSiteIds.includes(site.id)).map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>}
      {canManageSuppliers && suppliers.some((supplier) => !supplier.archived && supplier.sites.length === 0) && <section aria-label="Suppliers needing pub assignment" className="space-y-2 rounded-md border border-warning/40 bg-card p-4"><h2 className="text-sm font-semibold">Copied suppliers · assign pubs</h2><p className="text-xs text-muted-foreground">These suppliers and their products are linked, but are not assigned to pubs in this organisation yet. Choose the pubs each supplier serves. This does not change stock or prices.</p>{suppliers.filter((supplier) => !supplier.archived && supplier.sites.length === 0).map((supplier) => <div key={supplier.id} className="flex items-center justify-between gap-2 border-t border-border pt-2"><span className="text-sm">{supplier.name}</span><Button size="sm" variant="outline" onClick={() => editSupplier(supplier)}>Assign pubs</Button></div>)}</section>}
      <section className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {accounts.map((supplier) => {
          const stats = statsFor(supplier);
          return <button key={supplier.id} type="button" onClick={() => setSelectedSupplier(supplier)} className="min-w-0 rounded-md border border-border bg-card p-4 text-left transition-colors hover:border-primary/35 hover:bg-card/70 sm:p-5">
            <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><Building2 size={19} /></span><span className="min-w-0 flex-1"><span className="block truncate font-heading text-[23px] leading-tight">{supplier.name}</span><span className="mt-1 block truncate text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Account {supplier.accountNumber}</span></span><span className="rounded-sm bg-muted px-2 py-1 text-[9px] font-semibold text-muted-foreground">{formatQuantity(supplier.categories.length)} categories</span></div>
            <div className="mt-4 flex flex-wrap gap-1.5">{supplier.categories.map((category) => <span key={category} className="rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground">{category}</span>)}</div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3"><span><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Docs</span><strong className="mt-1 block text-sm tabular-nums">{formatQuantity(stats.docs.length)}</strong></span><span><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">QTD spend</span><strong className="mt-1 block truncate text-sm tabular-nums">{showPrices ? money(stats.spend) : "••••••"}</strong></span><span><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Last delivery</span><strong className="mt-1 block truncate text-sm tabular-nums">{dateLabel(stats.latestDelivery)}</strong></span></div>
            <div className="mt-3 flex items-center justify-between gap-2"><span className="min-w-0 truncate text-[10px] text-muted-foreground">{supplier.sites.filter((id) => activeSiteIds.includes(id)).map(siteName).join(" · ") || "Not assigned to a pub yet"}</span>{stats.alert && <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-warning/10 px-2 py-1 text-[9px] font-semibold text-warning"><TriangleAlert size={12} /> Attention</span>}</div>
            {stats.alert && <p className="mt-2 truncate text-[11px] font-medium text-warning">{stats.alert}</p>}
          </button>;
        })}
      </section>
      {accounts.length === 0 && <div className="grid min-h-64 place-items-center rounded-md border border-dashed border-border bg-card p-8 text-center"><div><p className="font-heading text-2xl">No supplier accounts found</p><p className="mt-1 text-sm text-muted-foreground">Try a different supplier name or pub.</p></div></div>}
      {canManageSuppliers && archivedSuppliers.length > 0 && <section className="rounded-md border border-border bg-muted/20 p-4"><div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Removed suppliers</h2><p className="mt-1 text-xs text-muted-foreground">Past paperwork stays in your records. Restore a supplier to use it again.</p></div><span className="rounded-sm bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">{formatQuantity(archivedSuppliers.length)}</span></div><div className="mt-3 divide-y divide-border rounded-md border border-border bg-card">{archivedSuppliers.map((supplier) => <div key={supplier.id} className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5"><span className="min-w-0"><span className="block truncate text-xs font-semibold">{supplier.name}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">Account {supplier.accountNumber}</span></span><Button variant="outline" size="sm" className="shrink-0" onClick={() => restoreSupplier(supplier)}>Restore</Button></div>)}</div></section>}
      <p className="text-[11px] text-muted-foreground">Quarter-to-date reflects approved supplier documents from 1 October 2026 onwards.</p>

      <Dialog open={Boolean(selectedSupplier)} onOpenChange={(open) => { if (!open) setSelectedSupplier(null); }}><DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">{selectedSupplier && (() => {
        const stats = statsFor(selectedSupplier);
        const productIds = [...new Set(stats.docs.flatMap((document) => document.lines.flatMap((line) => line.productId ? [line.productId] : [])))];
        return <><DialogHeader><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><Building2 size={14} /> Supplier account</div><DialogTitle className="font-heading text-3xl">{selectedSupplier.name}</DialogTitle><DialogDescription>Account {selectedSupplier.accountNumber} · serving {selectedSupplier.sites.filter((id) => activeSiteIds.includes(id)).map(siteName).join(", ")}</DialogDescription></DialogHeader>
          <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/45 p-3 text-xs"><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">Quarter spend</span><p className="mt-1 font-heading text-xl tabular-nums">{showPrices ? money(stats.spend) : "••••••"}</p></div><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">Documents</span><p className="mt-1 font-heading text-xl tabular-nums">{formatQuantity(stats.docs.length)}</p></div><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">Last delivery</span><p className="mt-1 font-heading text-xl tabular-nums">{dateLabel(stats.latestDelivery)}</p></div></div>
          {stats.alert && <div className="flex items-center gap-2 rounded-md border border-warning/25 bg-warning/5 p-3 text-xs font-medium text-warning"><TrendingUp size={15} /> {stats.alert}</div>}
          <div className="space-y-2"><h3 className="text-xs font-semibold">Recent documents</h3>{stats.docs.length ? stats.docs.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map((document) => <Link key={document.id} href={`/documents/${document.id}`} onClick={() => setSelectedSupplier(null)} className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5 hover:bg-muted/40"><FileText size={15} className="shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{document.number} · {document.type}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{dateLabel(document.date)} · {siteName(document.siteId)}</span></span><CellarStatus status={document.status} />{showPrices && <span className="text-xs font-semibold tabular-nums">{money(document.total)}</span>}</Link>) : <p className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground">No paperwork recorded for this supplier at the selected pubs.</p>}</div>
          {showPrices && <div className="space-y-2"><h3 className="flex items-center gap-2 text-xs font-semibold"><CalendarDays size={14} /> Last three prices by product</h3>{productIds.length ? productIds.map((productId) => {
            const product = data.products.find((item) => item.id === productId);
            if (!product) return null;
            const prices = stats.docs.flatMap((document) => document.lines.filter((line) => line.productId === productId).map((line) => ({ date: document.date, price: line.unitCost, number: document.number }))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
            return <div key={productId} className="rounded-md border border-border p-3"><div className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold">{productLabel(product)}</span><span className="shrink-0 text-[10px] text-muted-foreground">Current {money(product.cost)}</span></div><div className="mt-2 grid grid-cols-3 gap-2">{prices.length ? prices.map((entry) => <span key={`${entry.number}-${entry.date}`} className="rounded-sm bg-muted/50 p-2"><span className="block truncate text-[9px] text-muted-foreground">{dateLabel(entry.date)}</span><strong className="mt-1 block text-xs tabular-nums">{money(entry.price)}</strong></span>) : <span className="col-span-3 text-[10px] text-muted-foreground">No historical prices recorded.</span>}</div></div>;
          }) : <p className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground">Matched product prices will appear here as paperwork is reviewed.</p>}</div>}
          {canManageSuppliers && <div className="flex justify-end gap-2 border-t border-border pt-3"><Button variant="outline" size="sm" onClick={() => editSupplier(selectedSupplier)}>Edit supplier</Button><Button variant="destructive" size="sm" onClick={() => setSupplierToArchive(selectedSupplier)}>Remove supplier</Button></div>}
        </>;
      })()}</DialogContent></Dialog>
      <Dialog open={supplierDialogOpen} onOpenChange={(open) => { setSupplierDialogOpen(open); if (!open) setEditingSupplier(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle className="font-heading text-2xl">{editingSupplier ? "Edit supplier" : "Add a supplier"}</DialogTitle><DialogDescription>Choose the pubs this supplier serves. Shared suppliers and their products will appear at each selected pub.</DialogDescription></DialogHeader>
          <div className="mt-4 space-y-4">
            <div className="space-y-1.5"><Label htmlFor="supplier-name">Supplier name</Label><Input id="supplier-name" value={supplierName} onChange={(event) => setSupplierName(event.target.value)} placeholder="e.g. Local drinks wholesaler" maxLength={120} /></div>
            <div className="space-y-1.5"><Label htmlFor="supplier-account">Account number <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="supplier-account" value={supplierAccount} onChange={(event) => setSupplierAccount(event.target.value)} placeholder="Supplier account reference" maxLength={100} /></div>
            <div><p className="mb-2 text-sm font-medium">Categories supplied</p><div className="grid gap-2 sm:grid-cols-2">{supplierCategories.map((category) => <label key={category} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-xs"><Checkbox checked={supplierCategoryChoices.includes(category)} onCheckedChange={(checked) => setSupplierCategoryChoices((current) => checked === true ? [...new Set([...current, category])] : current.filter((item) => item !== category))} /><span>{category}</span></label>)}</div></div>
            <div><p className="mb-2 text-sm font-medium">Assigned pubs</p>{allowedSiteIds.length ? <div className="grid gap-2 sm:grid-cols-2">{sites.filter((site) => allowedSiteIds.includes(site.id)).map((site) => <label key={site.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-xs"><Checkbox checked={supplierSiteChoices.includes(site.id)} onCheckedChange={(checked) => setSupplierSiteChoices((current) => checked === true ? [...new Set([...current, site.id])] : current.filter((id) => id !== site.id))} /><span className="min-w-0 truncate">{site.name} · {site.town}</span></label>)}</div> : <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">Add a pub before setting up suppliers.</p>}</div>
          </div>
          <DialogFooter className="mt-5"><Button variant="outline" onClick={() => setSupplierDialogOpen(false)}>Cancel</Button><Button onClick={saveSupplier} disabled={!allowedSiteIds.length} className="gap-2"><Plus size={15} /> {editingSupplier ? "Save changes" : "Save supplier"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(supplierToArchive)} onOpenChange={(open) => { if (!open) setSupplierToArchive(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove {supplierToArchive?.name} from active suppliers?</AlertDialogTitle><AlertDialogDescription>This hides the supplier from future supplier choices at every pub. Existing paperwork, reports and product history remain available, and you can restore the supplier later. Keep at least one active supplier in your book.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep supplier</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={archiveSupplier}>Remove supplier</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
