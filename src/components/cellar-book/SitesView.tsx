"use client";

import Link from "next/link";
import { Building2, FileText, MapPin, ShieldCheck, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { sites } from "@/lib/cellar-data";
import { money, stockValue } from "@/lib/cellar-utils";

export default function SitesView() {
  const { data, role, siteId, canDo } = useCellarBook();
  const allowedSiteIds = role === "Site Manager" ? ["york"] : role === "Stock Taker" || role === "Area Manager" ? ["leeds", "york"] : sites.map((site) => site.id);
  const siteCards = sites.filter((site) => allowedSiteIds.includes(site.id) && (siteId === "group" || site.id === siteId));

  if (!canDo("view-sites")) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><ShieldCheck size={20} /></span><h2 className="mt-4 font-heading text-2xl">Site overview is locked for this role</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Site Managers and above can review pub details. Your current site’s stock is available in the ledger.</p></div></section>;

  return (
    <div className="space-y-5">
      <section><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Copper Kettle Group</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">The pubs, people and suppliers behind this stock ledger. Each site keeps its own on-hand balance and document trail.</p></section>
      <section className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {siteCards.map((site, index) => {
          const siteDocs = data.documents.filter((document) => document.siteId === site.id);
          const thisMonth = siteDocs.filter((document) => document.date >= "2026-11-01").length;
          const stockTotal = data.products.reduce((sum, product) => sum + stockValue(product, [site.id]), 0);
          const activeUsers = data.users.filter((user) => user.sites.includes(site.id) && user.status === "Active");
          const suppliersInUse = new Set(siteDocs.map((document) => document.supplierId)).size;
          return <article key={site.id} className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
            <div className="relative border-b border-border bg-accent/25 p-5"><div className="flex items-start justify-between gap-3"><span className="grid size-11 place-items-center rounded-sm bg-primary text-primary-foreground"><Store size={19} /></span><span className="rounded-sm border border-border bg-card/80 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{["City centre", "Historic quarter", "Market town"][index]}</span></div><h2 className="mt-4 truncate font-heading text-[27px] leading-tight">{site.name}</h2><p className="mt-1 text-xs font-medium text-muted-foreground">{site.town}, North Yorkshire</p><div className="mt-4 flex min-w-0 items-start gap-2 text-xs text-muted-foreground"><MapPin size={14} className="mt-0.5 shrink-0" /><span className="min-w-0">{site.address}</span></div></div>
            <div className="grid grid-cols-2 gap-px bg-border"><div className="bg-card p-4"><span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Stock value</span><p className="mt-1 font-heading text-2xl tabular-nums">{canDo("view-prices") ? money(stockTotal) : "••••••"}</p></div><div className="bg-card p-4"><span className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Documents this month</span><p className="mt-1 font-heading text-2xl tabular-nums">{thisMonth}</p></div><div className="bg-card p-4"><span className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Truck size={12} /> Suppliers</span><p className="mt-1 font-heading text-2xl tabular-nums">{Math.max(site.suppliers, suppliersInUse)}</p></div><div className="bg-card p-4"><span className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"><Building2 size={12} /> Active team</span><p className="mt-1 font-heading text-2xl tabular-nums">{activeUsers.length}</p></div></div>
            <div className="flex items-center justify-between gap-3 p-4"><span className="min-w-0"><span className="block text-[9px] uppercase tracking-[0.1em] text-muted-foreground">Site manager</span><span className="mt-0.5 block truncate text-xs font-semibold">{site.manager}</span></span><Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/inbox?site=${site.id}`} />} className="h-8 shrink-0 gap-1.5 text-xs"><FileText size={13} /> View paperwork</Button></div>
          </article>;
        })}
      </section>
      {siteCards.length === 0 && <div className="grid min-h-60 place-items-center rounded-md border border-dashed border-border bg-card p-8 text-center"><p className="text-sm text-muted-foreground">No assigned sites are available in this view.</p></div>}
      <p className="text-[10px] text-muted-foreground">Site contact and supplier counts are part of the CellarBook demo dataset.</p>
    </div>
  );
}
