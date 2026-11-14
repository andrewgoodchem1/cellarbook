"use client";

import { useState } from "react";
import Link from "next/link";
import { DatabaseBackup, Download, FileScan, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, roles, type PermissionAction } from "@/lib/cellar-data";
import { downloadCsv, siteName as getSiteName, supplierName as getSupplierName } from "@/lib/cellar-utils";

const permissions: Array<{ action: PermissionAction; label: string; detail: string }> = [
  { action: "upload-any", label: "Upload all document types", detail: "Create/scan delivery notes, invoices and credit notes for assigned pubs. Also allows editing that paperwork; approval is separate." },
  { action: "upload-delivery", label: "Upload delivery notes", detail: "Create/scan and edit delivery notes only. Redundant when Upload all document types is on." },
  { action: "approve", label: "Approve & post stock", detail: "Approve matched paperwork and review existing drafts. Invoices record costs but do not change stock. Does not grant new uploads." },
  { action: "edit", label: "Edit existing paperwork & draught setup", detail: "Edit existing paperwork/review drafts and configure draught lines for assigned pubs. Does not grant approval, new uploads or catalogue/staff management; use the separate checkboxes." },
  { action: "view-prices", label: "View prices & financial reports", detail: "Reveal supplier/product costs and financial reports. Turning off hides prices; it does not remove access to stock quantities." },
  { action: "stock-take", label: "Run stock takes", detail: "Record/complete counts and adjust opening stock and pub par levels. Mark paperwork checked; posting it still needs approval." },
  { action: "transfer-stock", label: "Transfer stock", detail: "Move stock only between assigned pubs, or record internal kitchen handovers. Cannot transfer into an unassigned pub." },
  { action: "record-wastage", label: "Wastage, cleaning & cocktail activity", detail: "Record wastage, line cleaning, prepared cocktail batches and serves. Creating/changing recipes stays Group Admin only." },
  { action: "manage-users", label: "Manage staff & assigned pubs", detail: "Invite/remove non-admin staff and change roles/pub assignments within your own pubs. No self-edits, admin grants or roles exceeding your own access. Includes staff-directory access." },
  { action: "manage-products", label: "Manage products", detail: "Add, edit, retire and restore shared catalogue products from suppliers serving your pubs. Requires View prices. Shared product details affect the whole organisation; other pubs’ stock balances are preserved." },
  { action: "view-settings", label: "Open Settings & role summaries", detail: "Open Settings and read current role permissions. Changing permission rules, thresholds and organisation-wide exports remains Group Admin only." },
  { action: "view-sites", label: "Open assigned pub profiles", detail: "Open the Sites page for assigned pubs. Other workflows still use assigned pubs when this is off; it is not a data-isolation switch." },
  { action: "view-team", label: "View staff directory", detail: "See staff in assigned pubs, not manage their access. Directory access also follows delegated staff management." },
];
const roleDescriptions = {
  "Group Admin": "All organisation pubs and actions; catalogue, recipe, pub and staff administration. Fixed access.",
  "Area Manager": "By default: approve paperwork, see prices/reports, transfer stock, view pubs/team, and record wastage/cleaning. New uploads and counts are off unless enabled.",
  "Site Manager": "By default: upload/edit/approve paperwork, count and transfer stock, view prices/pubs/team, and record wastage/cleaning in assigned pubs.",
  "Stock Taker": "By default: run counts, view prices/pubs/team and mark documents checked. Uploads, approvals, transfers and wastage are off unless enabled.",
  "Bar Supervisor": "By default: delivery-note uploads plus wastage/cleaning/cocktail activity in assigned pubs. Directory is off by default and can be enabled separately or through staff management.",
};

export default function SettingsView() {
  const { data, role, groupName, setThreshold, canDo, canForRole, setRolePermission, allowedSiteIds } = useCellarBook();
  const [activeTab, setActiveTab] = useState("overview");
  const isAdmin = role === "Group Admin";
  const visibleSites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const visibleSuppliers = data.suppliers.filter((supplier) => !supplier.archived && supplier.sites.some((id) => allowedSiteIds.includes(id)));
  const visibleStaff = data.users.filter((user) => user.status === "Active" && user.sites.some((id) => allowedSiteIds.includes(id)));
  const siteName = (id: string) => getSiteName(id, data.sites);
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const canUploadDocuments = canDo("upload-any") || canDo("upload-delivery");
  const exportAll = () => downloadCsv("cellarbook-documents.csv", [["Date", "Type", "Supplier", "Document number", "Site", "Status", "Total"], ...data.documents.map((document) => [document.date, document.type, supplierName(document.supplierId), document.number, siteName(document.siteId), document.status, document.total.toFixed(2)])]);
  const exportLedger = () => downloadCsv("cellarbook-stock-ledger.csv", [["Site", "Product", "Category", "Pack", "Opening", "On hand", "Current cost", "Stock value"], ...data.products.flatMap((product) => data.sites.map((site) => [site.name, productLabel(product), product.category, product.pack, product.opening[site.id] ?? 0, product.stock[site.id] ?? 0, product.cost.toFixed(2), ((product.stock[site.id] ?? 0) * product.cost).toFixed(2)]))]);

  if (!canDo("view-settings")) return <p role="status" className="rounded-md border border-border p-5 text-sm">Settings access is not enabled for your role. Ask a Group Admin to enable Open Settings &amp; role summaries.</p>;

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
            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Organisation</div><h2 className="mt-2 truncate font-heading text-[24px]">{groupName}</h2><p className="mt-1 text-xs text-muted-foreground">Your shared pub stock book</p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-4"><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Pubs · {visibleSites.length}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{visibleSites.map((site) => site.name).join(", ") || "No assigned pubs"}</p></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Products</span><strong className="mt-1 block text-lg tabular-nums">{data.products.filter((product) => !product.archived).length}</strong></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Team · {canDo("view-team") ? visibleStaff.length : "—"}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{canDo("view-team") ? visibleStaff.map((user) => user.name).join(", ") || "No active staff" : "Not available for this role"}</p></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Suppliers · {visibleSuppliers.length}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{visibleSuppliers.map((supplier) => supplier.name).join(", ") || "No assigned suppliers"}</p></div></div></article>

            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><FileScan size={14} /> Document scanning</div><h2 className="mt-2 font-heading text-[24px]">Read supplier paperwork from a photo</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Take a picture on your phone or upload a PDF. CellarBook prepares an editable draft for delivery notes, credit notes and invoices; check it before approving any stock change.</p>{canUploadDocuments ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} variant="outline" className="mt-4 gap-2"><FileScan size={14} /> Open document inbox</Button> : <p className="mt-4 text-[10px] text-muted-foreground">Your current role can review paperwork but can’t upload documents.</p>}</article>
          </section>

          {isAdmin && <>
            <section className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Approvals</div><h2 className="mt-1 font-heading text-[24px]">Price variance alert</h2><p className="mt-1 text-xs text-muted-foreground">Flag a supplier line when its unit cost changes by more than this percentage.</p></div><div className="flex items-center gap-2"><Input aria-label="Price variance threshold percentage" type="number" min="1" max="100" step="1" value={data.threshold} className="h-9 w-20 text-right tabular-nums" onChange={(event) => setThreshold(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /><span className="text-sm font-semibold">%</span></div></div><div className="mt-4 flex items-center justify-between gap-3 rounded-sm bg-muted/45 px-3 py-2.5 text-[11px]"><span className="text-muted-foreground">Current rule</span><span className="font-semibold">Notify when variance exceeds {data.threshold}%</span></div></section>

            <section className="grid gap-4 xl:grid-cols-2">
              <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><Download size={14} /> Exports</div><h2 className="mt-1 font-heading text-[24px]">Take the records with you</h2><p className="mt-1 text-xs text-muted-foreground">Download your pub group’s current records as spreadsheet-friendly CSV files.</p><div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" className="gap-2" onClick={exportAll}><Download size={14} /> Document inbox</Button><Button variant="outline" size="sm" className="gap-2" onClick={exportLedger}><Download size={14} /> Stock ledger</Button></div></article>
              <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><DatabaseBackup size={14} /> Shared records</div><h2 className="mt-1 font-heading text-[24px]">One stock book for the team</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Paperwork, stock counts, team access, wastage and line-cleaning records are saved to your pub group and available on each staff member’s account.</p></article>
            </section>
          </>}
          {!isAdmin && <p className="rounded-sm border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Group Admin access is required to change approval settings or export group records.</p>}
        </TabsContent>

        <TabsContent value="roles" className="mt-5">
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><ShieldCheck size={14} /> Role access</div>
              <h2 className="mt-1 font-heading text-[24px]">Roles &amp; permissions</h2>
              <p className="mt-1 text-xs text-muted-foreground">Checked means allowed by the effective role settings. Every action is still limited to assigned pubs, except Group Admin access. Descriptions below distinguish default roles from your current overrides.</p>
            </div>
            <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 sm:p-5">{roles.map((item) => <article key={item} className="min-w-0 rounded-md border border-border p-3 [overflow-wrap:anywhere]"><h3 className="text-sm font-semibold">{item}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">{roleDescriptions[item]}</p><p className="mt-2 text-xs"><strong>Currently allowed:</strong> {permissions.filter((permission) => canForRole(item, permission.action)).map((permission) => permission.label).join("; ") || "No optional capabilities"}.</p></article>)}</div>
            <p className="border-b border-border px-5 py-3 text-xs leading-5 text-muted-foreground">Always Group Admin only: manage suppliers/recipes, add/remove pubs, assign pub managers, import sales and change role rules. Product and staff management follow their own checkboxes. A role name never grants access to unassigned pubs. Changes apply on the next server request; staff should refresh to update visible controls. Enable View prices alongside Manage products; without it product management stays unavailable.</p>
            <div className="max-w-full overflow-x-auto" role="region" aria-label="Role permissions comparison" tabIndex={0}>
              <Table className="min-w-[1040px] table-fixed">
                <TableHeader><TableRow className="bg-muted/45 hover:bg-muted/45"><TableHead className="sticky left-0 z-10 w-[320px] whitespace-normal bg-muted pl-5">Capability</TableHead>{roles.map((item) => <TableHead key={item} className="w-36 whitespace-normal px-3 text-center">{item}</TableHead>)}</TableRow></TableHeader>
                <TableBody>{permissions.map((permission) => <TableRow key={permission.action}>
                  <TableCell className="sticky left-0 z-10 w-[320px] whitespace-normal break-words bg-card pl-5 pr-4 text-xs font-medium">{permission.label}<p className="mt-1 max-w-sm text-[11px] font-normal leading-5 text-muted-foreground">{permission.detail}</p></TableCell>
                  {roles.map((item) => <TableCell key={item} className="text-center">{item === "Group Admin" ? <span className="text-[10px] font-medium text-muted-foreground">Always on</span> : <Checkbox checked={canForRole(item, permission.action)} onCheckedChange={(checked) => setRolePermission(item, permission.action, checked === true)} disabled={!isAdmin || (permission.action === "view-team" && canForRole(item, "manage-users"))} aria-label={`${permission.label} for ${item}`} />}</TableCell>)}
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">Group Admin permissions stay on. Staff directory access follows its checkbox and is automatically included in staff management. Delegated staff managers cannot modify admins, themselves, unassigned pubs or grant stronger roles. Only Group Admins can change permissions, and changes are shared across your group. Checked boxes do not bypass document matching, site assignments or saved-record validation.</p>
          </section>
        </TabsContent>

        <TabsContent value="scan" className="mt-5"><section className="grid min-h-72 place-items-center rounded-md border border-border bg-card p-6 text-center sm:p-10"><div className="max-w-xl"><span className="mx-auto grid size-12 place-items-center rounded-full bg-accent text-primary"><FileScan size={20} /></span><p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary">Supplier paperwork</p><h2 className="mt-1 font-heading text-2xl">Camera photos and PDFs become editable drafts</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Scan delivery notes, credit notes and invoices, then review supplier details, dates, product lines and totals. Unmatched products stay flagged, and stock changes only after approval.</p>{canUploadDocuments ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} variant="outline" className="mt-5 gap-2"><FileScan size={14} /> Start a document scan</Button> : <p className="mt-5 text-xs text-muted-foreground">Your current role can review paperwork but can’t upload documents.</p>}</div></section></TabsContent>
      </Tabs>
    </div>
  );
}
