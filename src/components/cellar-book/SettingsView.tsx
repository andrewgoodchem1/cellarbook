"use client";

import { DatabaseBackup, Download, FileScan, RefreshCw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { can, roles, sites } from "@/lib/cellar-data";
import { downloadCsv, siteName, supplierName } from "@/lib/cellar-utils";
import { toast } from "sonner";

const matrix = [
  { label: "View all assigned sites", action: "view-sites" as const },
  { label: "Upload delivery notes", action: "upload-delivery" as const },
  { label: "Upload credits and invoices", action: "upload-any" as const },
  { label: "Approve stock movements", action: "approve" as const },
  { label: "Edit documents and products", action: "edit" as const },
  { label: "Run a stock take", action: "stock-take" as const },
  { label: "View prices and totals", action: "view-prices" as const },
  { label: "Manage people and access", action: "manage-users" as const },
];

export default function SettingsView() {
  const { data, role, setThreshold, resetDemo } = useCellarBook();
  const isAdmin = role === "Group Admin";
  const exportAll = () => downloadCsv("cellarbook-documents.csv", [["Date", "Type", "Supplier", "Document number", "Site", "Status", "Total"], ...data.documents.map((document) => [document.date, document.type, supplierName(document.supplierId), document.number, siteName(document.siteId), document.status, document.total.toFixed(2)])]);
  const exportLedger = () => downloadCsv("cellarbook-stock-ledger.csv", [["Site", "Product", "Category", "Pack", "Opening", "On hand", "Current cost", "Stock value"], ...data.products.flatMap((product) => sites.map((site) => [site.name, product.name, product.category, product.pack, product.opening[site.id] ?? 0, product.stock[site.id] ?? 0, product.cost.toFixed(2), ((product.stock[site.id] ?? 0) * product.cost).toFixed(2)]))]);

  if (!isAdmin) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><ShieldCheck size={20} /></span><h2 className="mt-4 font-heading text-2xl">Settings are locked for this role</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Only a Group Admin can change approval rules, review the full permission matrix or reset the demo workspace.</p></div></section>;

  return (
    <div className="space-y-5">
      <section><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Workspace preferences</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">Set how CellarBook reviews paperwork and who can change each part of the stock record.</p></section>

      <section className="grid gap-4 xl:grid-cols-2">
        <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Organisation</div><h2 className="mt-2 font-heading text-[24px]">The Copper Kettle Group</h2><p className="mt-1 text-xs text-muted-foreground">Multi-site pub operator · United Kingdom · GBP (£)</p><div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs"><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Pubs</span><strong className="mt-1 block text-lg tabular-nums">{sites.length}</strong></div><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Products</span><strong className="mt-1 block text-lg tabular-nums">{data.products.length}</strong></div><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Suppliers</span><strong className="mt-1 block text-lg tabular-nums">6</strong></div></div></article>

        <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><FileScan size={14} /> Document scanning</div><div className="mt-2 flex items-center gap-2"><span className="size-2 rounded-full bg-warning" /><h2 className="font-heading text-[24px]">Demo extraction active</h2></div><p className="mt-2 text-xs leading-5 text-muted-foreground">Uploads show sample extracted fields and line items only. No document AI service is connected, so real paperwork is not read automatically.</p><div className="mt-4 rounded-sm border border-warning/25 bg-warning/5 px-3 py-2 text-[10px] font-medium text-warning">Not connected · check every line before using the ledger</div></article>
      </section>

      <section className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Approvals</div><h2 className="mt-1 font-heading text-[24px]">Price variance alert</h2><p className="mt-1 text-xs text-muted-foreground">Flag a supplier line when its unit cost changes by more than this percentage.</p></div><div className="flex items-center gap-2"><Input aria-label="Price variance threshold percentage" type="number" min="1" max="100" step="1" value={data.threshold} className="h-9 w-20 text-right tabular-nums" onChange={(event) => setThreshold(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /><span className="text-sm font-semibold">%</span></div></div><div className="mt-4 flex items-center justify-between gap-3 rounded-sm bg-muted/45 px-3 py-2.5 text-[11px]"><span className="text-muted-foreground">Current rule</span><span className="font-semibold">Notify when variance exceeds {data.threshold}%</span></div></section>

      <section className="overflow-hidden rounded-md border border-border bg-card"><div className="border-b border-border px-4 py-4 sm:px-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><ShieldCheck size={14} /> Roles and permissions</div><h2 className="mt-1 font-heading text-[24px]">Who can do what</h2><p className="mt-1 text-xs text-muted-foreground">Access updates immediately when you change the demo role in the top bar.</p></div><div className="overflow-x-auto"><Table className="min-w-[840px]"><TableHeader><TableRow className="bg-muted/45 hover:bg-muted/45"><TableHead className="sticky left-0 min-w-[220px] bg-muted/45 pl-5">Permission</TableHead>{roles.map((item) => <TableHead key={item} className="min-w-[125px] text-center">{item}</TableHead>)}</TableRow></TableHeader><TableBody>{matrix.map((row) => <TableRow key={row.label}><TableCell className="sticky left-0 bg-card pl-5 text-xs font-medium">{row.label}</TableCell>{roles.map((item) => { const allowed = can(item, row.action); return <TableCell key={item} className="text-center">{allowed ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-success"><span className="size-1.5 rounded-full bg-success" /> Allowed</span> : <span className="text-[10px] text-muted-foreground">—</span>}</TableCell>; })}</TableRow>)}</TableBody></Table></div><p className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">Bar Supervisors can upload delivery notes only. Product prices, document totals and supplier spend remain hidden.</p></section>

      <section className="grid gap-4 xl:grid-cols-2">
        <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><Download size={14} /> Exports</div><h2 className="mt-1 font-heading text-[24px]">Take the records with you</h2><p className="mt-1 text-xs text-muted-foreground">Download the current demo records as a spreadsheet-friendly CSV.</p><div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" className="gap-2" onClick={exportAll}><Download size={14} /> Document inbox</Button><Button variant="outline" size="sm" className="gap-2" onClick={exportLedger}><Download size={14} /> Stock ledger</Button></div></article>
        <article className="rounded-md border border-destructive/25 bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-destructive"><DatabaseBackup size={14} /> Demo data</div><h2 className="mt-1 font-heading text-[24px]">Start fresh</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Restore the sample sites, suppliers, documents, products, team and completed count in this browser.</p><AlertDialog><AlertDialogTrigger render={<Button variant="outline" size="sm" className="mt-4 gap-2 border-destructive/25 text-destructive hover:bg-destructive/5" />}><RefreshCw size={14} /> Reset demo data</AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Reset this demo workspace?</AlertDialogTitle><AlertDialogDescription>This replaces local demo changes with the original CellarBook sample records. The reset can’t be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep my changes</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { resetDemo(); toast.success("Demo data restored", { description: "Documents, products and stock counts are back to their sample values." }); }}>Reset workspace</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></article>
      </section>
    </div>
  );
}
