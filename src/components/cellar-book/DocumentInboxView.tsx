"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownToLine, ArrowRight, ChevronDown, FilePlus2, FilterX, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import CellarStatus from "@/components/cellar-book/CellarStatus";
import UploadDocumentDialog from "@/components/cellar-book/UploadDocumentDialog";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import type { DocumentType } from "@/lib/cellar-data";
import { downloadCellarReportPdf } from "@/lib/cellar-report-pdf";
import { readCellarOperations } from "@/lib/cellar-operations";
import { dateLabel, downloadCsv, money, supplierName as getSupplierName } from "@/lib/cellar-utils";
import { toast } from "sonner";

const tabs = [
  { value: "all", label: "All documents" },
  { value: "delivery", label: "Delivery notes" },
  { value: "credit", label: "Credit notes" },
  { value: "invoice", label: "Invoices" },
  { value: "review", label: "Needs review" },
];

const typeTabs: Record<string, DocumentType | null> = {
  delivery: "Delivery note",
  credit: "Credit note",
  invoice: "Invoice",
};

function parseSupplierFilter(value: string | null): string[] {
  return value && value !== "all" ? value.split(",").filter(Boolean) : [];
}

export default function DocumentInboxView() {
  const { data, siteId, role, canDo, approveDocument, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers;
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const supplierName = (id: string) => getSupplierName(id, suppliers);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [siteFilter, setSiteFilter] = useState(searchParams.get("site") ?? "all");
  const [supplierFilter, setSupplierFilter] = useState(() => parseSupplierFilter(searchParams.get("supplier")));
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") ?? "all");
  const [fromDate, setFromDate] = useState(searchParams.get("from") ?? "");
  const [toDate, setToDate] = useState(searchParams.get("to") ?? "");
  const activeTab = searchParams.get("tab") ?? "all";
  const canUpload = canDo("upload-any") || canDo("upload-delivery");
  const canApprove = canDo("approve");
  const showPrices = canDo("view-prices");

  useEffect(() => {
    if (searchParams.get("upload") === "1" && canUpload) setUploadOpen(true);
  }, [searchParams, canUpload]);

  useEffect(() => setQuery(searchParams.get("q") ?? ""), [searchParams]);
  useEffect(() => setSupplierFilter(parseSupplierFilter(searchParams.get("supplier"))), [searchParams]);

  const updateUrl = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value && value !== "all") params.set(key, value);
    else params.delete(key);
    router.replace(`${pathname}${params.size ? `?${params.toString()}` : ""}`, { scroll: false });
  };

  const activeSiteIds = siteId === "group" ? allowedSiteIds : allowedSiteIds.includes(siteId) ? [siteId] : [allowedSiteIds[0]];
  const filtered = useMemo(() => data.documents.filter((document) => {
    if (!activeSiteIds.includes(document.siteId)) return false;
    if (siteFilter !== "all" && document.siteId !== siteFilter) return false;
    if (supplierFilter.length > 0 && !supplierFilter.includes(document.supplierId)) return false;
    if (statusFilter !== "all" && document.status !== statusFilter) return false;
    if (fromDate && document.date < fromDate) return false;
    if (toDate && document.date > toDate) return false;
    const tabType = typeTabs[activeTab];
    if (tabType && document.type !== tabType) return false;
    if (activeTab === "review" && !["Uploaded", "Needs review"].includes(document.status)) return false;
    const search = query.trim().toLowerCase();
    if (search && !`${document.number} ${supplierName(document.supplierId)} ${document.type} ${siteName(document.siteId)} ${document.uploadedBy}`.toLowerCase().includes(search)) return false;
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date)), [data.documents, activeSiteIds, siteFilter, supplierFilter, statusFilter, fromDate, toDate, activeTab, query]);

  const reviewCount = data.documents.filter((document) => activeSiteIds.includes(document.siteId) && ["Uploaded", "Needs review"].includes(document.status)).length;
  const reportSiteIds = siteFilter !== "all" && activeSiteIds.includes(siteFilter) ? [siteFilter] : activeSiteIds;
  const toggleSelected = (id: string, checked: boolean) => setSelectedIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  const selectAll = (checked: boolean) => setSelectedIds(checked ? filtered.filter((document) => document.status === "Needs review").map((document) => document.id) : []);
  const bulkApprove = () => {
    const eligible = filtered.filter((document) => selectedIds.includes(document.id) && document.status !== "Approved");
    eligible.forEach((document) => approveDocument(document.id));
    setSelectedIds([]);
    toast.success(`${eligible.length} document${eligible.length === 1 ? "" : "s"} approved`, { description: "Matched delivery and credit lines are reflected in the stock ledger." });
  };
  const exportList = () => downloadCsv("cellarbook-inbox.csv", [["Date", "Type", "Supplier", "Document number", "Site", "Lines", ...(showPrices ? ["Total"] : ["Quantity"]), "Status", "Uploaded by"], ...filtered.map((document) => [dateLabel(document.date), document.type, supplierName(document.supplierId), document.number, siteName(document.siteId), document.lines.length, ...(showPrices ? [document.total.toFixed(2)] : [document.lines.reduce((sum, line) => sum + line.quantity, 0)]), document.status, document.uploadedBy])]);
  const exportPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const counts = data.counts.filter((count) => reportSiteIds.includes(count.siteId) && (!fromDate || count.date >= fromDate) && (!toDate || count.date <= toDate));
      const transfers = data.transfers.filter((transfer) => reportSiteIds.includes(transfer.fromSiteId) || reportSiteIds.includes(transfer.toSiteId)).filter((transfer) => (!fromDate || transfer.date >= fromDate) && (!toDate || transfer.date <= toDate));
      const operations = readCellarOperations();
      const wastage = operations.wastage.filter((record) => reportSiteIds.includes(record.siteId) && (!fromDate || record.date >= fromDate) && (!toDate || record.date <= toDate));
      const cleaning = operations.cleaning.filter((record) => reportSiteIds.includes(record.siteId) && (!fromDate || record.date >= fromDate) && (!toDate || record.date <= toDate));
      if (filtered.length + counts.length + transfers.length + wastage.length + cleaning.length === 0) {
        toast.info("No matching cellar records", { description: "Adjust the date or pub filters, then try again." });
        return;
      }
      const result = await downloadCellarReportPdf({ documents: filtered, counts, transfers, wastage, cleaning, suppliers, sites, products: data.products, fromDate, toDate, showPrices });
      const photoSummary = result.photosMissing > 0
        ? `${result.photosIncluded} photos attached; ${result.photosMissing} saved photo${result.photosMissing === 1 ? " is" : "s are"} unavailable.`
        : `${result.photosIncluded} photo${result.photosIncluded === 1 ? "" : "s"} attached.`;
      toast.success("Combined PDF downloaded", { description: `${filtered.length} documents, ${counts.length} stocktakes, ${transfers.length} transfers, ${wastage.length} wastage entries and ${cleaning.length} line cleans. ${photoSummary}` });
    } catch {
      toast.error("The PDF couldn’t be prepared", { description: "Try again after checking that the matching paperwork is still available." });
    } finally {
      setIsExporting(false);
    }
  };
  const clearFilters = () => {
    setSiteFilter("all"); setSupplierFilter([]); setStatusFilter("all"); setFromDate(""); setToDate(""); setQuery("");
    router.replace(pathname, { scroll: false });
  };
  const toggleSupplier = (supplierId: string, checked: boolean) => {
    const next = checked ? [...new Set([...supplierFilter, supplierId])] : supplierFilter.filter((id) => id !== supplierId);
    setSupplierFilter(next);
    updateUrl("supplier", next.join(","));
  };
  const supplierFilterLabel = supplierFilter.length === 0
    ? "All suppliers"
    : supplierFilter.length === 1
      ? suppliers.find((supplier) => supplier.id === supplierFilter[0])?.name ?? "1 supplier"
      : `${supplierFilter.length} suppliers`;
  const closeUpload = (open: boolean) => {
    setUploadOpen(open);
    if (!open && searchParams.get("upload")) updateUrl("upload", "");
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Supplier paperwork</p><p className="mt-1 max-w-[62ch] text-sm leading-6 text-muted-foreground">Every delivery, credit and invoice in one place. Match the lines, check the figures, then post the movement to the right pub.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-9 gap-2" onClick={exportList}><ArrowDownToLine size={15} /> Export CSV</Button>
          <Button variant="outline" className="h-9 gap-2" onClick={exportPdf} disabled={isExporting}><ArrowDownToLine size={15} /> {isExporting ? "Preparing PDF…" : "Download combined report"}</Button>
          {canUpload && <Button className="h-9 gap-2" onClick={() => setUploadOpen(true)}><FilePlus2 size={15} /> Upload documents</Button>}
        </div>
      </section>

      <section className="rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 pt-3 sm:px-5">
          <Tabs value={activeTab} onValueChange={(value) => updateUrl("tab", value)}>
            <TabsList variant="line" className="w-full justify-start gap-1 overflow-x-auto rounded-none p-0">
              {tabs.map((tab) => <TabsTrigger key={tab.value} value={tab.value} className="flex-none gap-1.5 px-3 py-2 text-xs sm:text-sm"><span className="whitespace-nowrap">{tab.label}</span>{tab.value === "review" && reviewCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-warning/10 px-1 text-[9px] font-bold text-warning">{formatQuantity(reviewCount)}</span>}</TabsTrigger>)}
            </TabsList>
          </Tabs>
        </div>
        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-[minmax(190px,1fr)_150px_175px_145px_140px_140px_auto]">
          <div className="relative sm:col-span-2 xl:col-span-1"><Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search documents" className="h-9 pl-9" placeholder="Search supplier or document…" value={query} onChange={(event) => { setQuery(event.target.value); updateUrl("q", event.target.value); }} /></div>
          <Select value={siteFilter} onValueChange={(value) => { const next = value ?? "all"; setSiteFilter(next); updateUrl("site", next); }}><SelectTrigger aria-label="Filter by site" className="h-9 w-full"><SelectValue placeholder="All sites" /></SelectTrigger><SelectContent><SelectItem value="all">All sites</SelectItem>{sites.filter((site) => allowedSiteIds.includes(site.id)).map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select>
          <Popover>
            <PopoverTrigger render={<Button variant="outline" aria-label={`Filter suppliers: ${supplierFilterLabel}`} className="h-9 w-full justify-between gap-2 px-3" />}>
              <span className="min-w-0 flex-1 truncate text-left">{supplierFilterLabel}</span><ChevronDown size={14} />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-2">
              <div className="flex items-center justify-between gap-2 border-b border-border px-2 pb-2">
                <span className="text-xs font-semibold">Choose suppliers</span>
                <Button type="button" variant="ghost" size="xs" disabled={supplierFilter.length === 0} onClick={() => { setSupplierFilter([]); updateUrl("supplier", ""); }}>Clear</Button>
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto pt-2">
                {suppliers.map((supplier) => <div key={supplier.id} className="flex min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-muted">
                  <Checkbox aria-label={`Include ${supplier.name}`} checked={supplierFilter.includes(supplier.id)} onCheckedChange={(checked) => toggleSupplier(supplier.id, checked === true)} />
                  <span className="min-w-0 flex-1 truncate text-xs">{supplier.name}</span>
                </div>)}
              </div>
            </PopoverContent>
          </Popover>
          <Select value={statusFilter} onValueChange={(value) => { const next = value ?? "all"; setStatusFilter(next); updateUrl("status", next); }}><SelectTrigger aria-label="Filter by status" className="h-9 w-full"><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{["Uploaded", "Scanning", "Needs review", "Approved", "Disputed"].map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}</SelectContent></Select>
          <Input aria-label="From date" type="date" value={fromDate} className="h-9" onChange={(event) => { setFromDate(event.target.value); updateUrl("from", event.target.value); }} />
          <Input aria-label="To date" type="date" value={toDate} className="h-9" onChange={(event) => { setToDate(event.target.value); updateUrl("to", event.target.value); }} />
          <Button variant="ghost" className="h-9 gap-1 text-xs" onClick={clearFilters}><FilterX size={14} /> Clear</Button>
        </div>

        {canApprove && selectedIds.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/20 bg-accent/35 px-4 py-2.5 sm:px-5"><p className="text-xs font-medium">{formatQuantity(selectedIds.length)} selected for review</p><Button size="sm" className="h-8 gap-1.5" onClick={bulkApprove}><FilePlus2 size={14} /> Approve selected</Button></div>}

        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader><TableRow className="bg-muted/40 hover:bg-muted/40"><TableHead className="w-10 pl-5"><Checkbox aria-label="Select review-ready documents" checked={selectedIds.length > 0 && selectedIds.length === filtered.filter((document) => document.status === "Needs review").length} onCheckedChange={(checked) => selectAll(checked === true)} /></TableHead><TableHead>Date</TableHead><TableHead>Type</TableHead><TableHead>Supplier / ref</TableHead><TableHead>Site</TableHead><TableHead className="text-center">Lines</TableHead><TableHead className="text-right">{showPrices ? "Total" : "Qty"}</TableHead><TableHead>Status</TableHead><TableHead>Uploaded by</TableHead><TableHead className="w-9" /></TableRow></TableHeader>
            <TableBody>
              {filtered.map((document) => <TableRow key={document.id} className="group">
                <TableCell className="pl-5"><Checkbox aria-label={`Select ${document.number}`} checked={selectedIds.includes(document.id)} disabled={document.status !== "Needs review" || !canApprove} onCheckedChange={(checked) => toggleSelected(document.id, checked === true)} /></TableCell>
                <TableCell className="whitespace-nowrap text-xs tabular-nums">{dateLabel(document.date)}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{document.type}</TableCell>
                <TableCell><Link href={`/documents/${document.id}`} className="block max-w-[190px] truncate text-sm font-semibold hover:text-primary">{supplierName(document.supplierId)}<span className="ml-1.5 text-xs font-normal text-muted-foreground">{document.number}</span></Link></TableCell>
                <TableCell className="max-w-[150px] truncate text-xs">{siteName(document.siteId)}</TableCell>
                <TableCell className="text-center text-xs tabular-nums">{formatQuantity(document.lines.length)}</TableCell>
                <TableCell className="text-right text-xs font-semibold tabular-nums">{showPrices ? money(document.total) : document.lines.reduce((sum, line) => sum + line.quantity, 0)}</TableCell>
                <TableCell><CellarStatus status={document.status} /></TableCell>
                <TableCell className="max-w-[130px] truncate text-xs text-muted-foreground">{document.uploadedBy}</TableCell>
                <TableCell><Link aria-label={`Open ${document.number}`} href={`/documents/${document.id}`} className="grid size-7 place-items-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"><ArrowRight size={14} /></Link></TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-border md:hidden">
          {filtered.map((document) => <article key={document.id} className="flex min-w-0 gap-3 p-4">
            {canApprove && document.status === "Needs review" && <Checkbox aria-label={`Select ${document.number}`} checked={selectedIds.includes(document.id)} onCheckedChange={(checked) => toggleSelected(document.id, checked === true)} className="mt-1" />}
            <Link href={`/documents/${document.id}`} className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2"><span className="min-w-0 truncate text-sm font-semibold">{supplierName(document.supplierId)}</span><CellarStatus status={document.status} /></div>
              <p className="mt-1 truncate text-xs text-muted-foreground">{document.type} · {document.number} · {dateLabel(document.date)}</p>
              <div className="mt-3 flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate text-muted-foreground">{siteName(document.siteId)} · {formatQuantity(document.lines.length)} lines</span><span className="shrink-0 font-semibold tabular-nums">{showPrices ? money(document.total) : `${document.lines.reduce((sum, line) => sum + line.quantity, 0)} units`}</span></div>
            </Link>
          </article>)}
        </div>

        {filtered.length === 0 && <div className="grid min-h-64 place-items-center px-5 text-center"><div><span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary"><SlidersHorizontal size={18} /></span>{data.documents.filter((document) => activeSiteIds.includes(document.siteId)).length === 0 && activeTab === "all" && canUpload ? <><p className="mt-3 text-sm font-semibold">No supplier paperwork yet</p><p className="mt-1 text-xs text-muted-foreground">Add your first delivery note, credit note or invoice to start the site’s stock record.</p><Button size="sm" className="mt-3 gap-2" onClick={() => setUploadOpen(true)}><FilePlus2 size={14} /> Upload documents</Button></> : <><p className="mt-3 text-sm font-semibold">No paperwork matches those filters</p><p className="mt-1 text-xs text-muted-foreground">Try widening the date range or clearing a filter.</p><Button variant="outline" size="sm" className="mt-3" onClick={clearFilters}>Clear filters</Button></>}</div></div>}
        <div className="flex flex-col gap-1 border-t border-border px-4 py-3 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-5"><span>Showing {formatQuantity(filtered.length)} of {formatQuantity(data.documents.filter((document) => activeSiteIds.includes(document.siteId)).length)} documents</span><span className="tabular-nums">{showPrices ? `Queue value ${money(filtered.reduce((sum, document) => sum + document.total, 0))}` : `${filtered.reduce((sum, document) => sum + document.lines.reduce((lineSum, line) => lineSum + line.quantity, 0), 0)} total units`}</span></div>
      </section>
      <UploadDocumentDialog open={uploadOpen} onOpenChange={closeUpload} />
    </div>
  );
}
