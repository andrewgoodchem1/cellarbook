"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useState } from "react";
import Link from "next/link";
import { Building2, FileText, MapPin, Plus, ShieldCheck, Store, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import DraughtSetupDialog from "@/components/cellar-book/DraughtSetupDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import type { Site } from "@/lib/cellar-data";
import { money, stockValue } from "@/lib/cellar-utils";

interface SiteForm {
  name: string;
  town: string;
  address: string;
  manager: string;
}

const emptyForm: SiteForm = { name: "", town: "", address: "", manager: "" };

export default function SitesView() {
  const { data, role, siteId, canDo, addSite, updateSiteManager, deleteSite, allowedSiteIds } = useCellarBook();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Site | null>(null);
  const [draughtSetupSite, setDraughtSetupSite] = useState<Site | null>(null);
  const [form, setForm] = useState<SiteForm>(emptyForm);
  const [supplierIds, setSupplierIds] = useState<string[]>([]);
  const siteCards = data.sites.filter((site) => allowedSiteIds.includes(site.id) && (siteId === "group" || site.id === siteId));
  const activeStaff = data.users.filter((user) => user.status === "Active");
  const isAdmin = role === "Group Admin";

  const createSite = () => {
    const name = form.name.trim();
    const town = form.town.trim();
    const address = form.address.trim();
    if (!name || !town || !address) {
      toast.error("Add a pub name, town and address first.");
      return;
    }
    if (data.sites.some((site) => site.name.trim().toLowerCase() === name.toLowerCase())) {
      toast.error("A pub with that name already exists.");
      return;
    }
    const id = `${town.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "site"}-${Date.now().toString(36)}`;
    const manager = activeStaff.find((user) => user.id === form.manager);
    const created = addSite({ id, name, town, address, manager: manager?.name ?? "Not assigned", suppliers: supplierIds.length }, supplierIds);
    if (!created) {
      toast.error("This role can’t add pubs.");
      return;
    }
    setForm(emptyForm);
    setSupplierIds([]);
    setCreateOpen(false);
    toast.success(`${name} added to your sites.`);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const name = deleteTarget.name;
    if (deleteSite(deleteTarget.id)) {
      toast.success(`${name} removed from your sites.`);
      setDeleteTarget(null);
    } else {
      toast.error("Keep at least one pub in the group.");
    }
  };

  if (!canDo("view-sites")) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><ShieldCheck size={20} /></span><h2 className="mt-4 font-heading text-2xl">Site overview is locked for this role</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Site Managers and above can review pub details. Your current site’s stock is available in the ledger.</p></div></section>;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Copper Kettle Group</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">The pubs, people and suppliers behind this stock ledger. Each site keeps its own on-hand balance and document trail.</p></div>
        {isAdmin && <Button className="h-9 shrink-0 gap-2" onClick={() => setCreateOpen(true)}><Plus size={15} /> Add a site</Button>}
      </section>
      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-3 sm:px-5"><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Draught stock setup</p><h2 className="mt-1 font-heading text-2xl">What each pub sells on draught</h2><p className="mt-1 text-xs text-muted-foreground">Choose each pub’s draught products and the pints lost per line clean.</p></div>
        <div className="divide-y divide-border">
          {siteCards.map((site) => {
            const lineNames = (site.draughtLines ?? []).map((line) => data.products.find((product) => product.id === line.productId)?.name).filter((name): name is string => Boolean(name));
            return <div key={site.id} className="flex min-w-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="min-w-0"><p className="truncate text-sm font-semibold">{site.name} <span className="font-normal text-muted-foreground">· {site.town}</span></p><p className="mt-1 truncate text-xs text-muted-foreground">{lineNames.length ? lineNames.join(" · ") : "No draught products set up yet"}</p></div>
              {canDo("edit") && <Button variant="outline" size="sm" className="shrink-0" onClick={() => setDraughtSetupSite(site)}>Set up draught lines</Button>}
            </div>;
          })}
        </div>
      </section>
      <section className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {siteCards.map((site) => {
          const siteDocs = data.documents.filter((document) => document.siteId === site.id);
          const thisMonth = siteDocs.filter((document) => document.date >= "2026-11-01").length;
          const stockTotal = data.products.reduce((sum, product) => sum + stockValue(product, [site.id]), 0);
          const activeUsers = data.users.filter((user) => user.sites.includes(site.id) && user.status === "Active");
          const siteSuppliers = data.suppliers.filter((supplier) => supplier.sites.includes(site.id) || siteDocs.some((document) => document.supplierId === supplier.id));
          return <article key={site.id} className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
            <div className="relative border-b border-border bg-accent/25 p-5"><div className="flex items-start justify-between gap-3"><span className="grid size-11 place-items-center rounded-sm bg-primary text-primary-foreground"><Store size={19} /></span><div className="flex items-center gap-2"><span className="rounded-sm border border-border bg-card/80 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{site.town}</span>{isAdmin && <AlertDialog open={deleteTarget?.id === site.id} onOpenChange={(open) => setDeleteTarget(open ? site : null)}><AlertDialogTrigger render={<Button variant="ghost" size="icon" aria-label={`Remove ${site.name}`} title={data.sites.length <= 1 ? "Keep at least one pub in the group" : `Remove ${site.name}`} disabled={data.sites.length <= 1} className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" />}><Trash2 size={15} /></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove {site.name}?</AlertDialogTitle><AlertDialogDescription>This permanently removes the pub’s documents, stock counts and balances, and clears its staff and supplier assignments. This can’t be undone. At least one pub must remain in the group.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep this pub</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={confirmDelete}>Remove pub</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}</div></div><h2 className="mt-4 truncate font-heading text-[27px] leading-tight">{site.name}</h2><p className="mt-1 text-xs font-medium text-muted-foreground">{site.town}</p><div className="mt-4 flex min-w-0 items-start gap-2 text-xs text-muted-foreground"><MapPin size={14} className="mt-0.5 shrink-0" /><span className="min-w-0">{site.address}</span></div></div>
            <div className="grid grid-cols-2 gap-px bg-border">
              <div className="bg-card p-4"><span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Stock value</span><p className="mt-1 font-heading text-2xl tabular-nums">{canDo("view-prices") ? money(stockTotal) : "••••••"}</p></div>
              <div className="bg-card p-4"><span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Documents this month</span><p className="mt-1 font-heading text-2xl tabular-nums">{formatQuantity(thisMonth)}</p></div>
              <div className="min-w-0 bg-card p-4"><span className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Truck size={12} /> Suppliers · {formatQuantity(siteSuppliers.length)}</span><p className="mt-1 break-words text-xs leading-5">{siteSuppliers.map((supplier) => `${supplier.name}${supplier.archived ? " (removed)" : ""}`).join(", ") || "No suppliers assigned"}</p></div>
              <div className="min-w-0 bg-card p-4"><span className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Building2 size={12} /> Active team · {formatQuantity(activeUsers.length)}</span><p className="mt-1 break-words text-xs leading-5">{canDo("view-team") ? activeUsers.map((user) => user.name).join(", ") || "No active staff" : "Names not available for this role"}</p></div>
            </div>
            <div className="flex items-center justify-between gap-3 p-4"><div className="min-w-0 flex-1"><Label htmlFor={`site-manager-${site.id}`} className="text-[9px] font-medium uppercase tracking-[0.1em] text-muted-foreground">Site manager</Label>{canDo("edit") ? <Select value={data.users.find((user) => user.name === site.manager && user.status === "Active")?.id ?? "unassigned"} onValueChange={(value) => { const updated = updateSiteManager(site.id, value && value !== "unassigned" ? value : null); if (updated) toast.success("Site manager updated."); else toast.error("Couldn’t update the site manager."); }}><SelectTrigger id={`site-manager-${site.id}`} className="mt-1 h-9 w-full max-w-56"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unassigned">Not assigned</SelectItem>{activeStaff.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}</SelectContent></Select> : <p className="mt-0.5 truncate text-xs font-semibold">{site.manager}</p>}</div><Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/inbox?site=${site.id}`} />} className="h-8 shrink-0 gap-1.5 text-xs"><FileText size={13} /> View paperwork</Button></div>
          </article>;
        })}
      </section>
      {siteCards.length === 0 && <div className="grid min-h-60 place-items-center rounded-md border border-dashed border-border bg-card p-8 text-center"><p className="text-sm text-muted-foreground">No assigned sites are available in this view.</p></div>}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">Add a pub site</DialogTitle><DialogDescription>Give the pub its own stock balances and assign the suppliers it uses.</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="site-name">Pub name</Label><Input id="site-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. The Railway Arms" /></div><div className="space-y-1.5"><Label htmlFor="site-town">Town or city</Label><Input id="site-town" value={form.town} onChange={(event) => setForm({ ...form, town: event.target.value })} placeholder="e.g. Leeds" /></div><div className="space-y-1.5"><Label htmlFor="site-manager">Site manager</Label><Select value={form.manager || "unassigned"} onValueChange={(value) => setForm({ ...form, manager: value && value !== "unassigned" ? value : "" })}><SelectTrigger id="site-manager" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unassigned">Not assigned</SelectItem>{activeStaff.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="site-address">Address</Label><Input id="site-address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="Street and postcode" /></div></div><div><p className="mb-2 text-sm font-medium">Suppliers for this pub</p><div className="grid gap-2 sm:grid-cols-2">{data.suppliers.filter((supplier) => !supplier.archived).map((supplier) => <label key={supplier.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2.5 text-xs"><Checkbox checked={supplierIds.includes(supplier.id)} onCheckedChange={(checked) => setSupplierIds((current) => checked === true ? [...current, supplier.id] : current.filter((id) => id !== supplier.id))} /><span className="min-w-0 truncate">{supplier.name}</span></label>)}</div></div><DialogFooter><Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button><Button onClick={createSite} className="gap-2"><Plus size={15} /> Add site</Button></DialogFooter></DialogContent></Dialog>
      {draughtSetupSite && <DraughtSetupDialog site={draughtSetupSite} onClose={() => setDraughtSetupSite(null)} />}
    </div>
  );
}
