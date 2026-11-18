"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useState } from "react";
import Link from "next/link";
import { DatabaseBackup, Download, FileText, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, roles, type Role, type PermissionAction } from "@/lib/cellar-data";
import { downloadCsv, siteName as getSiteName, supplierName as getSupplierName } from "@/lib/cellar-utils";

const permissions: Array<{ action: PermissionAction; label: string }> = [
  { action: "upload-any", label: "Add any paperwork" },
  { action: "upload-delivery", label: "Add delivery notes" },
  { action: "approve", label: "Approve & post stock" },
  { action: "edit", label: "Edit paperwork & pub setup" },
  { action: "manage-products", label: "Add & edit products (View supplier prices required)" },
  { action: "view-prices", label: "View supplier prices" },
  { action: "stock-take", label: "Run stock takes" },
  { action: "transfer-stock", label: "Transfer stock between pubs" },
  { action: "record-wastage", label: "Record wastage" },
  { action: "record-cleaning", label: "Record line cleaning" },
  { action: "record-recipes", label: "Record cocktail batches & servings" },
  { action: "manage-users", label: "Manage team members" },
  { action: "view-sites", label: "View assigned pub details" },
  { action: "view-team", label: "View team directory" },
];

export default function SettingsView() {
  const { data, role, groupName, setThreshold, canDo, canForRole, setRolePermission, allowedSiteIds } = useCellarBook();
  const [activeTab, setActiveTab] = useState("overview");
  const [selectedRole, setSelectedRole] = useState<Role>("Bar Staff");
  const isAdmin = role === "Group Admin";
  const visibleSites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const visibleSuppliers = data.suppliers.filter((supplier) => !supplier.archived && supplier.sites.some((id) => allowedSiteIds.includes(id)));
  const visibleStaff = data.users.filter((user) => user.status === "Active" && user.sites.some((id) => allowedSiteIds.includes(id)));
  const siteName = (id: string) => getSiteName(id, data.sites);
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const canUploadDocuments = canDo("upload-any") || canDo("upload-delivery");
  const exportAll = () => downloadCsv("cellarbook-documents.csv", [["Date", "Type", "Supplier", "Document number", "Site", "Status", "Total"], ...data.documents.map((document) => [document.date, document.type, supplierName(document.supplierId), document.number, siteName(document.siteId), document.status, document.total.toFixed(2)])]);
  const exportLedger = () => downloadCsv("cellarbook-stock-ledger.csv", [["Site", "Product", "Category", "Pack", "Opening", "On hand", "Current cost", "Stock value"], ...data.products.flatMap((product) => data.sites.map((site) => [site.name, productLabel(product), product.category, product.pack, product.opening[site.id] ?? 0, product.stock[site.id] ?? 0, product.cost.toFixed(2), ((product.stock[site.id] ?? 0) * product.cost).toFixed(2)]))]);

  return (
    <div className="space-y-5">
      <section><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Workspace preferences</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">See how paperwork, stock approvals and team access are handled across your pubs.</p></section>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="line" className="w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border p-0">
          <TabsTrigger value="overview" className="flex-none px-3 py-2 text-xs sm:text-sm">Overview</TabsTrigger>
          <TabsTrigger value="roles" className="flex-none px-3 py-2 text-xs sm:text-sm">Roles &amp; permissions</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-5 space-y-4">
          <section className="rounded-md border border-border bg-card p-4 sm:p-5"><h2 className="font-heading text-2xl">Record retention</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Completed stocktakes and their saved history are kept for 12 calendar months after completion. Older sheets without completion timestamps use the completion audit date, then the sheet date. Unfinished counts are kept. Wastage is kept for two calendar months after its recorded date. Older records are permanently cleared automatically when the organisation is opened, refreshed or saved; inactive organisations are cleaned on their next access. Export reports before expiry. Deleting expired history never reverses stock balances, transfers or recipe batches. Cleaning records and supplier paperwork are unchanged.</p></section>
          <section className="grid gap-4 xl:grid-cols-2">
            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Organisation</div><h2 className="mt-2 truncate font-heading text-[24px]">{groupName}</h2><p className="mt-1 text-xs text-muted-foreground">Your shared pub stock book</p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3 sm:grid-cols-4"><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Pubs · {formatQuantity(visibleSites.length)}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{visibleSites.map((site) => site.name).join(", ") || "No assigned pubs"}</p></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Products</span><strong className="mt-1 block text-lg tabular-nums">{formatQuantity(data.products.filter((product) => !product.archived).length)}</strong></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Team · {canDo("view-team") ? visibleStaff.length : "—"}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{canDo("view-team") ? visibleStaff.map((user) => user.name).join(", ") || "No active staff" : "Not available for this role"}</p></div><div className="min-w-0"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Suppliers · {formatQuantity(visibleSuppliers.length)}</span><p className="mt-1 max-h-16 overflow-y-auto break-words text-xs leading-5">{visibleSuppliers.map((supplier) => supplier.name).join(", ") || "No assigned suppliers"}</p></div></div></article>

            <article className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><FileText size={14} /> Supplier paperwork</div><h2 className="mt-2 font-heading text-[24px]">Enter supplier paperwork manually</h2><p className="mt-2 text-xs leading-5 text-muted-foreground">Enter delivery notes, credit notes and invoices by hand, then check the details before approving any stock change. Existing documents remain available.</p>{canUploadDocuments ? <Button nativeButton={false} render={<Link href="/inbox?upload=1" />} variant="outline" className="mt-4 gap-2"><FileText size={14} /> Open document inbox</Button> : <p className="mt-4 text-[10px] text-muted-foreground">Your current role can review paperwork but can’t add documents.</p>}</article>
          </section>

          {isAdmin && <>
            <section className="rounded-md border border-border bg-card p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><SlidersHorizontal size={14} /> Approvals</div><h2 className="mt-1 font-heading text-[24px]">Price variance alert</h2><p className="mt-1 text-xs text-muted-foreground">Flag a supplier line when its unit cost changes by more than this percentage.</p></div><div className="flex items-center gap-2"><Input aria-label="Price variance threshold percentage" type="number" min="1" max="100" step="1" value={data.threshold} className="h-9 w-20 text-right tabular-nums" onChange={(event) => setThreshold(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /><span className="text-sm font-semibold">%</span></div></div><div className="mt-4 flex items-center justify-between gap-3 rounded-sm bg-muted/45 px-3 py-2.5 text-[11px]"><span className="text-muted-foreground">Current rule</span><span className="font-semibold">Notify when variance exceeds {formatQuantity(data.threshold)}%</span></div></section>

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
              <p className="mt-1 text-xs text-muted-foreground">Saved role permissions apply automatically to all current and newly invited staff with that role, at every pub assigned to them. Adding a pub does not grant staff access: assign it in People & access. Product names, packaging and costs are shared; stock stays pub-specific. Supplier changes and retiring/restoring products remain Group Admin-only.</p>
            </div>
            <div className="px-4 py-4 sm:px-5"><label htmlFor="permission-role" className="mb-2 block text-xs font-medium">Select role</label><Select value={selectedRole} onValueChange={(value) => value && setSelectedRole(value as Role)}><SelectTrigger id="permission-role" className="w-full sm:w-64"><SelectValue /></SelectTrigger><SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="overflow-x-auto">
              <Table className="min-w-[320px]">
                <TableHeader><TableRow className="bg-muted/45 hover:bg-muted/45"><TableHead className="min-w-[180px] bg-muted/45 pl-5">Capability</TableHead><TableHead className="min-w-[110px] text-center">{selectedRole}</TableHead></TableRow></TableHeader>
                <TableBody>{permissions.map((permission) => <TableRow key={permission.action}>
                  <TableCell className="max-w-72 whitespace-normal break-words bg-card pl-5 text-xs font-medium">{permission.label}</TableCell>
                  <TableCell className="text-center">{selectedRole === "Group Admin" ? <span className="text-[10px] font-medium text-muted-foreground">Always on</span> : <Checkbox checked={canForRole(selectedRole, permission.action)} onCheckedChange={(checked) => setRolePermission(selectedRole, permission.action, checked === true)} disabled={!isAdmin || permission.action === "manage-users"} aria-label={`${permission.label} for ${selectedRole}`} />}</TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">Group Admin permissions stay on; team management, staff approvals and permission changes remain Group Admin-only. Bar Staff default to wastage only, but you can enable additional capabilities here. Line cleaning and cocktail batches/servings are separate permissions. Site Managers can always set their assigned pubs’ par levels. Changes save automatically for this organisation; staff should refresh to pick up new access.</p>
          </section>
        </TabsContent>

      </Tabs>
    </div>
  );
}
