"use client";

import { useState } from "react";
import Link from "next/link";
import { DatabaseBackup, Download, FileScan, RefreshCw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { roles, sites, type PermissionAction } from "@/lib/cellar-data";
import { downloadCsv, siteName, supplierName } from "@/lib/cellar-utils";
import { toast } from "sonner";

const permissions: Array<{ action: PermissionAction; label: string }> = [
  { action: "upload-any", label: "Upload any paperwork" },
  { action: "upload-delivery", label: "Upload delivery notes" },
  { action: "approve", label: "Approve & post stock" },
  { action: "edit", label: "Edit documents, products & suppliers" },
  { action: "view-prices", label: "View supplier prices" },
  { action: "stock-take", label: "Run stock takes" },
  { action: "transfer-stock", label: "Transfer stock between pubs" },
  { action: "record-wastage", label: "Record wastage & line cleaning" },
  { action: "manage-users", label: "Manage team members" },
  { action: "view-sites", label: "View assigned pub details" },
  { action: "view-team", label: "View team directory" },
];

export default function SettingsView() {
  const { data, role, setThreshold, resetDemo, canDo, canForRole, setRolePermission } = useCellarBook();
  const [activeTab, setActiveTab] = useState("overview");
  const isAdmin = role === "Group Admin";
  const canUploadDocuments = canDo("upload-any") || canDo("upload-delivery");
  const exportAll = () => downloadCsv("cellarbook-documents.csv", [["Date", "Type", "Supplier", "Document number", "Site", "Status", "Total"], ...data.documents.map((document) => [document.date, document.type, supplierName(document.supplierId), document.number, siteName(document.siteId), document.status, document.total.toFixed(2)])]);
  const exportLedger = () => downloadCsv("cellarbook-stock-ledger.csv", [["Site", "Product", "Category", "Pack", "Opening", "On hand", "Current cost", "Stock value"], ...data.products.flatMap((product) => sites.map((site) => [site.name, product.name, product.category, product.pack, product.opening[site.id] ?? 0, product.stock[site.id] ?? 0, product.cost.toFixed(2), ((product.stock[site.id] ?? 0) * product.cost).toFixed(2)]))]);

  return (
    <div className="space-y-5">
      <section><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Workspace preferences</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">See how paperwork, stock approvals and team access are handled across your pubs.</p></section>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="line" className="w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border p-0">
          <TabsTrigger value="overview" className="flex-none px-3 py-2 text-xs sm:text-sm">Overview</TabsTrigger>
          <TabsTrigger value="roles" className="flex-none px-3 py-2 text-xs sm:text-sm">Roles &amp; permissions</TabsTrigger>
          <TabsTrigger value="scan" className="flex-none px-3 py-2 text-xs sm:text-sm">Document scan</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-5 space-y-4">
          <section className="grid gap-4 xl:grid-cols-2">
            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Organisation</div><h2 className="mt-2 font-heading text-[24px]">The Copper Kettle Group</h2><p className="mt-1 text-xs text-muted-foreground">Multi-site pub operator · United Kingdom · GBP (£)</p><div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs"><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Pubs</span><strong className="mt-1 block text-lg tabular-nums">{sites.length}</strong></div><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Products</span><strong className="mt-1 block text-lg tabular-nums">{data.products.filter((product) => !product.archived).length}</strong></div><div><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Suppliers</span><strong className="mt-1 block text-lg tabular-nums">6</strong></div></div></article>

            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><FileScan size={14} /> Document scanning</div><h2 className="mt-2 font-heading text-[24px]">Read supplier paperwork from a photo</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Take a picture on your phone or upload a PDF. CellarBook prepares an editable draft for delivery notes, credit notes and invoices; check it before approving any stock change.</p>{canUploadDocuments ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} variant="outline" className="mt-4 gap-2"><FileScan size={14} /> Open document inbox</Button> : <p className="mt-4 text-[10px] text-muted-foreground">Your current role can review paperwork but can’t upload documents.</p>}</article>
          </section>

          {isAdmin && <>
            <section className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Approvals</div><h2 className="mt-1 font-heading text-[24px]">Price variance alert</h2><p className="mt-1 text-xs text-muted-foreground">Flag a supplier line when its unit cost changes by more than this percentage.</p></div><div className="flex items-center gap-2"><Input aria-label="Price variance threshold percentage" type="number" min="1" max="100" step="1" value={data.threshold} className="h-9 w-20 text-right tabular-nums" onChange={(event) => setThreshold(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /><span className="text-sm font-semibold">%</span></div></div><div className="mt-4 flex items-center justify-between gap-3 rounded-sm bg-muted/45 px-3 py-2.5 text-[11px]"><span className="text-muted-foreground">Current rule</span><span className="font-semibold">Notify when variance exceeds {data.threshold}%</span></div></section>

            <section className="grid gap-4 xl:grid-cols-2">
              <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><Download size={14} /> Exports</div><h2 className="mt-1 font-heading text-[24px]">Take the records with you</h2><p className="mt-1 text-xs text-muted-foreground">Download the current demo records as spreadsheet-friendly CSV files.</p><div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" className="gap-2" onClick={exportAll}><Download size={14} /> Document inbox</Button><Button variant="outline" size="sm" className="gap-2" onClick={exportLedger}><Download size={14} /> Stock ledger</Button></div></article>
              <article className="rounded-md border border-destructive/25 bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-destructive"><DatabaseBackup size={14} /> Demo data</div><h2 className="mt-1 font-heading text-[24px]">Start fresh</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Clear saved changes and restore the original sample sites, suppliers, documents, products, team, stock counts and eight-week sales history.</p><AlertDialog><AlertDialogTrigger render={<Button variant="outline" size="sm" className="mt-4 gap-2 border-destructive/25 text-destructive hover:bg-destructive/5" />}><RefreshCw size={14} /> Reset demo data</AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Reset this demo workspace?</AlertDialogTitle><AlertDialogDescription>This clears saved demo changes and restores the original CellarBook sample records, including the sales history. The reset can’t be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep my changes</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => { resetDemo(); toast.success("Demo data restored", { description: "Documents, products, stock counts and weekly sales are back to their sample values." }); }}>Reset workspace</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></article>
            </section>
          </>}
          {!isAdmin && <p className="rounded-sm border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Group Admin access is required to change approval settings, export records or reset the demo data.</p>}
        </TabsContent>

        <TabsContent value="roles" className="mt-5">
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><ShieldCheck size={14} /> Role access</div>
              <h2 className="mt-1 font-heading text-[24px]">Roles &amp; permissions</h2>
              <p className="mt-1 text-xs text-muted-foreground">Choose which actions each role can use. Changes apply immediately in this preview.</p>
            </div>
            <div className="overflow-x-auto">
              <Table className="min-w-[940px]">
                <TableHeader><TableRow className="bg-muted/45 hover:bg-muted/45"><TableHead className="sticky left-0 min-w-[220px] bg-muted/45 pl-5">Capability</TableHead>{roles.map((item) => <TableHead key={item} className="min-w-[135px] text-center">{item}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{permissions.map((permission) => <TableRow key={permission.action}>
                  <TableCell className="sticky left-0 bg-card pl-5 text-xs font-medium">{permission.label}</TableCell>
                  {roles.map((item) => <TableCell key={item} className="text-center">{item === "Group Admin" ? <span className="text-[10px] font-medium text-muted-foreground">Always on</span> : <Checkbox checked={canForRole(item, permission.action)} onCheckedChange={(checked) => setRolePermission(item, permission.action, checked === true)} disabled={!isAdmin || (item === "Bar Supervisor" && permission.action === "view-team")} aria-label={`${permission.label} for ${item}`} />}</TableCell>)}
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">Group Admin permissions stay on. Bar Supervisors can’t view the team directory; Area Managers, Site Managers and Stock Takers can. Only Group Admins can change role permissions. Changes are saved in this browser preview.</p>
          </section>
        </TabsContent>

        <TabsContent value="scan" className="mt-5"><section className="grid min-h-72 place-items-center rounded-md border border-border bg-card p-6 text-center sm:p-10"><div className="max-w-xl"><span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-primary"><FileScan size={20} /></span><p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary">Supplier paperwork</p><h2 className="mt-1 font-heading text-2xl">Camera photos and PDFs become editable drafts</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Scan delivery notes, credit notes and invoices, then review supplier details, dates, product lines and totals. Unmatched products stay flagged, and stock changes only after approval.</p>{canUploadDocuments ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} variant="outline" className="mt-5 gap-2"><FileScan size={14} /> Start a document scan</Button> : <p className="mt-5 text-xs text-muted-foreground">Your current role can review paperwork but can’t upload documents.</p>}</div></section></TabsContent>
      </Tabs>
    </div>
  );
}
