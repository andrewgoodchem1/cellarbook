"use client";


import { productServesSites } from "@/lib/cellar-site-stock";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Beer, Boxes, CircleAlert, FileCheck2, FileClock, PoundSterling, Truck } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import CellarStatus from "@/components/cellar-book/CellarStatus";
import { dateLabel, money, siteName, stockValue, supplierName as getSupplierName } from "@/lib/cellar-utils";

const weekStarts = ["2026-09-30", "2026-10-07", "2026-10-14", "2026-10-21", "2026-10-28", "2026-11-04"];

export default function DashboardView() {
  const { data, siteId, canDo, memberName } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers.filter((supplier) => !supplier.archived && supplier.sites.some((id) => siteId === "group" || id === siteId));
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const greetingName = memberName.split(" ")[0] || "team";
  const siteIds = siteId === "group" ? sites.map((site) => site.id) : [siteId];
  const documents = data.documents.filter((document) => siteIds.includes(document.siteId));
  const visibleMoney = canDo("view-prices");
  const needingWork = documents.filter((document) => ["Uploaded", "Scanning", "Needs review"].includes(document.status));
  const awaitingApproval = documents.filter((document) => document.status === "Needs review").length;
  const deliveries = documents.filter((document) => document.type === "Delivery note" && document.deliveryDate >= "2026-11-04");
  const receivedValue = documents.filter((document) => document.type === "Delivery note" && document.status === "Approved" && document.deliveryDate >= "2026-11-04").reduce((sum, document) => sum + document.total, 0);
  const credits = documents.filter((document) => document.type === "Credit note" && document.status !== "Approved").length;
  const siteProducts = data.products.filter((product) => productServesSites(product, data.suppliers, siteIds));
  const onHandValue = siteProducts.reduce((sum, product) => sum + stockValue(product, siteIds), 0);

  const spendByWeek = useMemo(() => weekStarts.map((start, index) => {
    const end = weekStarts[index + 1] ?? "2026-11-11";
    const weekDocs = documents.filter((document) => document.deliveryDate >= start && document.deliveryDate < end && document.status === "Approved");
    return {
      week: new Date(`${start}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      spend: Number(weekDocs.reduce((sum, document) => sum + document.total, 0).toFixed(2)),
      cases: weekDocs.reduce((sum, document) => sum + document.lines.reduce((lineSum, line) => lineSum + line.quantity, 0), 0),
    };
  }), [documents]);

  const attention = [
    ...documents.filter((document) => document.lines.some((line) => !line.productId)).map((document) => ({ document, title: "Unmatched product", detail: `${supplierName(document.supplierId)} · ${document.number}`, tone: "warning" })),
    ...documents.filter((document) => document.lines.some((line) => line.productId === "moretti" && line.unitCost > (data.products.find((product) => product.id === "moretti")?.cost ?? 0) * (1 + data.threshold / 100))).map((document) => ({ document, title: "Price variance", detail: `${supplierName(document.supplierId)} · ${document.number}`, tone: "warning" })),
    ...documents.filter((document) => document.type === "Credit note" && document.status !== "Approved").map((document) => ({ document, title: "Credit needs reconciling", detail: `${supplierName(document.supplierId)} · ${document.number}`, tone: "info" })),
  ].slice(0, 4);

  const kpis = [
    { title: "Documents to process", value: String(needingWork.length).padStart(2, "0"), note: "Across selected sites", icon: FileClock, change: "Uploaded, scanning or review", warm: true },
    { title: "Awaiting approval", value: String(awaitingApproval).padStart(2, "0"), note: "Matched and ready to post", icon: FileCheck2, change: "Needs an approver", warm: true },
    { title: "Deliveries this week", value: String(deliveries.length).padStart(2, "0"), note: "Since 04 November", icon: Truck, change: `${deliveries.reduce((sum, document) => sum + document.lines.reduce((lineSum, line) => lineSum + line.quantity, 0), 0)} line items`, warm: false },
    { title: "Value received", value: visibleMoney ? money(receivedValue) : "••••••", note: "Approved deliveries", icon: PoundSterling, change: visibleMoney ? "Net of credits" : "Hidden for this role", warm: false },
    { title: "Open credit notes", value: String(credits).padStart(2, "0"), note: "Waiting to be matched", icon: ArrowDownRight, change: "Check supplier claims", warm: true },
    { title: "Stock value on hand", value: visibleMoney ? money(onHandValue) : "••••••", note: "Current ledger balance", icon: Boxes, change: `${siteProducts.filter((product) => !product.archived).length} active products`, warm: false },
  ];

  return (
    <div className="space-y-7">
      <section className="flex flex-col gap-3 border-b border-[var(--paper-line)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Wednesday · 11 November 2026</p>
          <h2 className="mt-1 font-heading text-3xl tracking-tight sm:text-4xl">Good morning, {greetingName}.</h2>
          <p className="mt-1 text-sm text-muted-foreground">Here’s what needs your attention across {siteId === "group" ? "the group" : siteName(siteId, sites)}.</p>
        </div>
        {canDo("upload-any") || canDo("upload-delivery") ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} className="h-10 gap-2 self-start sm:self-auto"><FileCheck2 size={16} /> Add a document</Button> : <Button nativeButton={false} render={<Link href="/inbox" />} variant="outline" className="h-10 gap-2 self-start sm:self-auto"><FileCheck2 size={16} /> Review inbox</Button>}
      </section>

      <section aria-label="Stock and document overview" className="grid grid-cols-2 gap-3 xl:grid-cols-3 2xl:grid-cols-6">
        {kpis.map(({ title, value, note, icon: Icon, change, warm }) => (
          <article key={title} className={`min-w-0 rounded-md border p-4 ${warm ? "border-warning/25 bg-warning/5" : "border-border bg-card"}`}>
            <div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-medium text-muted-foreground">{title}</p><Icon size={16} className={warm ? "shrink-0 text-warning" : "shrink-0 text-primary/65"} /></div>
            <p className="mt-3 truncate font-heading text-[29px] leading-none tabular-nums sm:text-[32px]">{value}</p>
            <p className="mt-2 truncate text-[11px] text-muted-foreground">{note}</p>
            <p className={`mt-3 truncate text-[10px] font-semibold ${warm ? "text-warning" : "text-primary"}`}>{change}</p>
          </article>
        ))}
      </section>

      <section className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.8fr)]">
        <article className="min-w-0 rounded-md border border-border bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Trading pulse</p><h3 className="mt-1 font-heading text-[24px]">{visibleMoney ? "Supplier spend" : "Items received"}</h3></div>
            <span className="rounded-sm border border-border px-2 py-1 text-[10px] font-medium text-muted-foreground">Last 6 weeks</span>
          </div>
          <div className="mt-5 h-[230px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={spendByWeek} margin={{ top: 6, right: 4, bottom: 0, left: -18 }}>
                <CartesianGrid vertical={false} stroke="var(--paper-line)" strokeDasharray="3 3" />
                <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickFormatter={(value: number) => visibleMoney ? `£${Math.round(value / 100) * 100}` : `${value}`} />
                <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={{ borderRadius: "var(--radius)", borderColor: "var(--border)", background: "var(--popover)", color: "var(--foreground)" }} formatter={(value) => [visibleMoney ? money(Number(value)) : `${value} items`, visibleMoney ? "Spend" : "Items received"]} />
                <Bar dataKey={visibleMoney ? "spend" : "cases"} fill="var(--primary)" radius={[3, 3, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground"><span className="size-2 rounded-full bg-primary" /> {visibleMoney ? "Approved supplier invoices and deliveries" : "Matched line quantities from approved deliveries"}</div>
        </article>

        <article className="min-w-0 rounded-md border border-border bg-card p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Needs attention</p><h3 className="mt-1 font-heading text-[24px]">Before the next count</h3></div><span className="rounded-sm bg-warning/10 px-2 py-1 text-[10px] font-semibold text-warning">{attention.length} open</span></div>
          <div className="mt-4 divide-y divide-border">
            {attention.length === 0 ? <p className="py-5 text-sm text-muted-foreground">You’re all caught up. Nothing needs review.</p> : attention.map(({ document, title, detail, tone }) => (
              <Link key={`${document.id}-${title}`} href={`/documents/${document.id}`} className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0 hover:bg-muted/50">
                <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-sm ${tone === "warning" ? "bg-warning/10 text-warning" : "bg-info/10 text-info"}`}><CircleAlert size={15} /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{title}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span></span>
                <ArrowRight size={15} className="mt-1 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </div>
          <Button nativeButton={false} render={<Link href="/inbox?tab=review" />} variant="outline" className="mt-4 h-9 w-full gap-2 text-xs">Review all documents <ArrowRight size={14} /></Button>
        </article>
      </section>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
        <article className="min-w-0 rounded-md border border-border bg-card">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Latest paperwork</p><h3 className="mt-1 font-heading text-[22px]">Recent documents</h3></div><Button nativeButton={false} render={<Link href="/inbox" />} variant="ghost" size="sm" className="gap-1 text-xs">Full inbox <ArrowUpRight size={14} /></Button></div>
          <div className="divide-y divide-border">
            {documents.slice(0, 5).map((document) => <Link key={document.id} href={`/documents/${document.id}`} className="flex min-w-0 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 sm:px-5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-secondary text-primary"><FileCheck2 size={16} /></span>
              <span className="min-w-0 flex-1"><span className="flex items-center gap-2 truncate text-sm font-semibold">{supplierName(document.supplierId)} <span className="hidden font-normal text-muted-foreground sm:inline">· {document.number}</span></span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{document.type} · {dateLabel(document.date)} · {siteName(document.siteId, sites)}</span></span>
              <span className="hidden shrink-0 sm:block"><CellarStatus status={document.status} /></span>
              <span className="shrink-0 text-right text-sm font-semibold tabular-nums">{visibleMoney ? money(document.total) : `${document.lines.reduce((sum, line) => sum + line.quantity, 0)} items`}</span>
            </Link>)}
          </div>
        </article>

        <article className="min-w-0 rounded-md border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Suppliers</p><h3 className="mt-1 font-heading text-[22px]">Recent movement</h3></div><Beer size={17} className="text-primary" /></div>
          <div className="mt-4 space-y-4">
            {suppliers.slice(0, 4).map((supplier, index) => {
              const supplierDocs = documents.filter((document) => document.supplierId === supplier.id);
              return <div key={supplier.id} className="flex min-w-0 items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-background text-xs font-bold text-primary">{supplier.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{supplier.name}</span><span className="block truncate text-xs text-muted-foreground">{supplierDocs.length} docs · last {dateLabel(supplier.lastDelivery)}</span></span>
                <span className="text-right text-sm font-semibold tabular-nums">{visibleMoney ? money(supplier.spend / 6) : `${[12, 9, 6, 5][index]} lines`}</span>
              </div>;
            })}
          </div>
          <Button nativeButton={false} render={<Link href="/suppliers" />} variant="outline" className="mt-5 h-9 w-full gap-2 text-xs">See supplier accounts <ArrowRight size={14} /></Button>
        </article>
      </section>
      <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><span className="size-1.5 rounded-full bg-success" /> Figures reflect the selected pub view in your shared stock book.</p>
    </div>
  );
}
