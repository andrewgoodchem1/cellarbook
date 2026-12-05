"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileText, Info, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ProductPicker from "@/components/cellar-book/ProductPicker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, type CellarDocument, type DocumentLine, type DocumentType, type Site, type Supplier, type UploadReviewDraft } from "@/lib/cellar-data";
import { money } from "@/lib/cellar-utils";
import { toast } from "sonner";
import { clearOtherSupplierMatches, productsForDocumentSupplier } from "@/lib/cellar-upload";

function signedLineTotal(line: DocumentLine, type: DocumentType) {
  return line.credit || type === "Credit note" ? -Math.abs(line.lineTotal) : Math.abs(line.lineTotal);
}

function signedSubtotal(lines: DocumentLine[], type: DocumentType) {
  return Number(lines.reduce((sum, line) => sum + signedLineTotal(line, type), 0).toFixed(2));
}

function recalculate(document: CellarDocument, lines: DocumentLine[], preserveVat: boolean): CellarDocument {
  const subtotal = signedSubtotal(lines, document.type);
  const vat = preserveVat ? document.vat : Number((subtotal * 0.2).toFixed(2));
  return { ...document, lines, subtotal, vat, total: Number((subtotal + vat).toFixed(2)) };
}

interface ReviewEditorProps {
  draft: UploadReviewDraft;
  products: ReturnType<typeof useCellarBook>["data"]["products"];
  sites: Site[];
  suppliers: Supplier[];
  priceVisible: boolean;
  role: ReturnType<typeof useCellarBook>["role"];
  allowedSiteIds: string[];
  readOnly: boolean;
  onChange: (draft: UploadReviewDraft) => void;
}

function ReviewEditor({ draft, products, sites, suppliers, priceVisible, role, allowedSiteIds, readOnly, onChange }: ReviewEditorProps) {
  const document = draft.document;
  const permittedSites = sites.filter((site) => allowedSiteIds.includes(site.id));
  const lineSubtotal = signedSubtotal(document.lines, document.type);
  const linesReconcile = Math.abs(lineSubtotal - document.subtotal) < 0.01;
  const totalsReconcile = Math.abs(document.subtotal + document.vat - document.total) < 0.01;
  const lineDifference = Math.abs(lineSubtotal - document.subtotal);
  const totalDifference = Math.abs(document.subtotal + document.vat - document.total);

  const patchDocument = (patch: Partial<CellarDocument>) => onChange({ ...draft, document: { ...document, ...patch } });
  const patchLine = (lineId: string, patch: Partial<DocumentLine>) => {
    const lines = document.lines.map((line) => {
      if (line.id !== lineId) return line;
      const chosen = patch.productId ? products.find((product) => product.id === patch.productId) : undefined;
      const isCredit = document.type === "Credit note" || (patch.credit ?? line.credit);
      const rawQuantity = patch.quantity === undefined ? line.quantity : Number(patch.quantity);
      const quantity = isCredit ? -Math.abs(rawQuantity) : Math.abs(rawQuantity);
      const next = {
        ...line,
        ...patch,
        credit: isCredit,
        quantity,
        ...(chosen ? { description: productLabel(chosen), pack: chosen.pack, unitCost: chosen.cost } : {}),
      };
      next.lineTotal = Number((next.quantity * next.unitCost).toFixed(2));
      return next;
    });
    onChange({ ...draft, document: recalculate(document, lines, draft.source === "scan") });
  };

  const setDocumentType = (nextType: DocumentType) => {
    const lines = document.lines.map((line) => {
      const credit = nextType === "Credit note";
      const quantity = credit ? -Math.abs(line.quantity) : Math.abs(line.quantity);
      return { ...line, credit, quantity, lineTotal: Number((quantity * line.unitCost).toFixed(2)) };
    });
    onChange({ ...draft, document: recalculate({ ...document, type: nextType }, lines, draft.source === "scan") });
  };

  const patchTotals = (field: "subtotal" | "vat" | "total", value: number) => {
    if (field === "total") {
      patchDocument({ total: value });
      return;
    }
    const subtotal = field === "subtotal" ? value : document.subtotal;
    const vat = field === "vat" ? value : field === "subtotal" && draft.source !== "scan" ? Number((subtotal * 0.2).toFixed(2)) : document.vat;
    patchDocument({ [field]: value, subtotal, vat, total: Number((subtotal + vat).toFixed(2)) });
  };

  const addLine = () => {
    const line: DocumentLine = {
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      description: "",
      productId: null,
      pack: "",
      quantity: document.type === "Credit note" ? -1 : 1,
      unitCost: 0,
      lineTotal: 0,
      credit: document.type === "Credit note",
    };
    onChange({ ...draft, document: recalculate(document, [...document.lines, line], draft.source === "scan") });
  };

  const removeLine = (lineId: string) => onChange({ ...draft, document: recalculate(document, document.lines.filter((line) => line.id !== lineId), draft.source === "scan") });

  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-5 disabled:opacity-80">
      {draft.source === "scan" ? <div className={`rounded-md border px-4 py-3.5 ${draft.extractionWarnings?.length ? "border-warning/25 bg-warning/5" : "border-info/25 bg-info/5"}`}>
        <p className={`flex items-start gap-2 text-xs font-semibold leading-5 ${draft.extractionWarnings?.length ? "text-warning" : "text-info"}`}><Info size={15} className="mt-0.5 shrink-0" />Read from your paperwork. Check every field before approval; scanned details can need correction.</p>
        {!!draft.extractionWarnings?.length && <ul className="mt-2 max-h-36 list-disc space-y-1 overflow-y-auto pl-8 text-[11px] leading-4 text-warning">{draft.extractionWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul>}
      </div> : draft.source === "manual" ? <div className="rounded-md border border-info/25 bg-info/5 px-4 py-3.5"><p className="flex items-start gap-2 text-xs font-semibold leading-5 text-info"><Info size={15} className="mt-0.5 shrink-0" />Manual entry. Confirm all details before approval; approving posts real stock movements.</p></div> : <div className="rounded-md border border-warning/25 bg-warning/5 px-4 py-3.5"><p className="flex items-start gap-2 text-xs font-semibold leading-5 text-warning"><Info size={15} className="mt-0.5 shrink-0" />This is an older saved draft. Check and replace its details with the actual paperwork before approval.</p></div>}

      <section className="rounded-md border border-border bg-card">
        <div className="flex items-center gap-3 border-b border-border px-4 py-3.5"><span className="grid size-9 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><FileText size={17} /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{draft.filename}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{draft.source === "scan" ? "Details read from paperwork · check before posting" : draft.source === "manual" ? "Entered by hand" : "Older draft · replace before posting"}</span></span><span className="shrink-0 rounded-full bg-accent px-2 py-1 text-[9px] font-semibold text-accent-foreground">{draft.source === "scan" ? "Scanned draft" : draft.source === "manual" ? "Manual entry" : "Saved draft"}</span></div>
        <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5"><Label>Supplier</Label><Select value={document.supplierId} onValueChange={(value) => { if (!value) return; const supplier = suppliers.find((item) => item.id === value); patchDocument({ supplierId: value, accountNumber: supplier?.accountNumber ?? document.accountNumber, lines: clearOtherSupplierMatches(document.lines, products, value) }); }}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.filter((supplier) => !supplier.archived || supplier.id === document.supplierId).map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}{supplier.archived ? " · removed" : ""}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label>Pub site</Label><Select value={document.siteId} onValueChange={(value) => { if (value) patchDocument({ siteId: value }); }}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{permittedSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><div className="flex items-center gap-1.5"><Label>Document type</Label>{role === "Bar Supervisor" && <Tooltip><TooltipTrigger render={<button type="button" aria-label="Role limit on document type" className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted"><Info size={12} /></button>} /><TooltipContent>Bar Supervisors can upload delivery notes only.</TooltipContent></Tooltip>}</div><Select value={document.type} onValueChange={(value) => { if (value) setDocumentType(value as DocumentType); }}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(["Delivery note", "Credit note", "Invoice"] as DocumentType[]).map((item) => <SelectItem key={item} value={item} disabled={role === "Bar Supervisor" && item !== "Delivery note"} title={role === "Bar Supervisor" && item !== "Delivery note" ? "Bar Supervisors can upload delivery notes only." : undefined}>{item}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label>Document number</Label><Input value={document.number} onChange={(event) => patchDocument({ number: event.target.value })} placeholder="Enter reference" className="tabular-nums" /></div>
          <div className="space-y-1.5"><Label>Document date</Label><Input type="date" value={document.date} onChange={(event) => patchDocument({ date: event.target.value })} /></div>
          <div className="space-y-1.5"><Label>Delivery date</Label><Input type="date" value={document.deliveryDate} onChange={(event) => patchDocument({ deliveryDate: event.target.value })} /></div>
          <div className="space-y-1.5"><Label>Account number</Label><Input value={document.accountNumber ?? ""} onChange={(event) => patchDocument({ accountNumber: event.target.value })} /></div>
          {priceVisible && <div className="space-y-1.5"><Label>Subtotal (£)</Label><Input type="number" step="0.01" value={document.subtotal} onChange={(event) => patchTotals("subtotal", Number(event.target.value))} className="tabular-nums" /></div>}
          {priceVisible && <div className="space-y-1.5"><Label>VAT (£)</Label><Input type="number" step="0.01" value={document.vat} onChange={(event) => patchTotals("vat", Number(event.target.value))} className="tabular-nums" /></div>}
          {priceVisible && <div className="space-y-1.5"><Label>Total (£)</Label><Input type="number" step="0.01" value={document.total} onChange={(event) => patchTotals("total", Number(event.target.value))} className="tabular-nums" /></div>}
        </div>
      </section>

        <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex flex-col gap-2 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">{draft.source === "scan" ? "Scanned lines" : "Document lines"}</p><h2 className="mt-0.5 font-heading text-xl">Match the products</h2></div><p className="text-[10px] text-muted-foreground">Only the selected supplier’s products are shown. Pack sizes follow the catalogue selection.</p></div>
        {document.lines.length === 0 ? <div className="grid min-h-32 place-items-center px-4 text-center"><div><p className="text-sm font-medium">No line items yet</p><p className="mt-1 text-xs text-muted-foreground">Add each product from the paperwork manually.</p></div></div> : <div className="divide-y divide-border">
          {document.lines.map((line) => <article key={line.id} className="grid min-w-0 gap-3 px-3 py-3 sm:px-4 xl:grid-cols-[minmax(180px,1.4fr)_minmax(130px,1fr)_90px_130px_115px_34px] xl:items-center">
            <div className="min-w-0 space-y-2"><div className="flex items-center gap-2"><Input aria-label="Product description" value={line.description} onChange={(event) => patchLine(line.id, { description: event.target.value, productId: null })} placeholder="Type the line description" className={`h-9 min-w-0 text-xs ${line.productId ? "" : "border-warning/40"}`} />{!line.productId && <span className="shrink-0 rounded-full bg-warning/10 px-2 py-1 text-[9px] font-semibold text-warning">Unmatched</span>}</div><div className="text-[10px] text-muted-foreground">{line.pack || "Pack size not set"}{!line.productId && <span className="ml-1 text-warning">· match required for stock posting</span>}</div></div>
            <div className="min-w-0"><Label className="mb-1 block text-[9px] text-muted-foreground xl:hidden">Catalogue product</Label><ProductPicker products={productsForDocumentSupplier(products, document.supplierId, line.productId)} productId={line.productId} onSelect={(productId) => patchLine(line.id, { productId })} /></div>
            <div><Label className="mb-1 block text-[9px] text-muted-foreground xl:hidden">Quantity</Label><Input aria-label={`Quantity for ${line.description || "line item"}`} type="number" step="0.1" value={line.quantity} onChange={(event) => patchLine(line.id, { quantity: Number(event.target.value) })} className={`h-9 text-right tabular-nums ${line.quantity < 0 ? "text-destructive" : ""}`} /></div>
            {priceVisible && <div><Label className="mb-1 block text-[9px] text-muted-foreground xl:hidden">Unit cost (£)</Label><Input aria-label={`Unit cost for ${line.description || "line item"}`} type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => patchLine(line.id, { unitCost: Number(event.target.value) })} className="h-9 text-right tabular-nums" /></div>}
            {priceVisible && <div className="text-right"><Label className="mb-1 block text-[9px] text-muted-foreground xl:hidden">Line total</Label><span className="inline-flex h-9 items-center text-xs font-semibold tabular-nums">{money(signedLineTotal(line, document.type))}</span></div>}
            <div className="flex items-center justify-between gap-2 xl:justify-end"><Label className={`inline-flex items-center gap-1.5 text-[10px] ${line.credit || document.type === "Credit note" ? "font-semibold text-destructive" : "text-muted-foreground"}`}><Checkbox aria-label={`Mark ${line.description || "line item"} as a credit`} checked={line.credit || document.type === "Credit note"} disabled={document.type === "Credit note"} onCheckedChange={(checked) => { const credit = checked === true; const quantity = credit ? -Math.abs(line.quantity) : Math.abs(line.quantity); patchLine(line.id, { credit, quantity }); }} /> Credit line</Label><Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${line.description || "line item"}`} onClick={() => removeLine(line.id)}><Trash2 size={14} /></Button></div>
          </article>)}
        </div>}
        <Button type="button" variant="ghost" className="h-10 w-full justify-start gap-2 rounded-none border-t border-border px-4 text-xs font-semibold text-primary" onClick={addLine}><Plus size={14} /> Add line</Button>
        {priceVisible && <div className="grid gap-2 border-t border-border bg-muted/35 px-4 py-3 text-[11px] sm:grid-cols-2"><div className={`flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 ${linesReconcile ? "bg-success/5 text-success" : "bg-warning/10 text-warning"}`}><span className="flex min-w-0 items-center gap-1.5">{linesReconcile ? <Check size={13} /> : <AlertTriangle size={13} />}<span className="truncate">Lines vs stated subtotal · {linesReconcile ? "Reconciles" : `${money(lineDifference)} difference`}</span></span><span className="shrink-0 tabular-nums">{money(lineSubtotal)} / {money(document.subtotal)}</span></div><div className={`flex items-center justify-between gap-2 rounded-sm px-2 py-1.5 ${totalsReconcile ? "bg-success/5 text-success" : "bg-warning/10 text-warning"}`}><span className="flex min-w-0 items-center gap-1.5">{totalsReconcile ? <Check size={13} /> : <AlertTriangle size={13} />}<span className="truncate">Subtotal + VAT vs stated total · {totalsReconcile ? "Reconciles" : `${money(totalDifference)} difference`}</span></span><span className="shrink-0 tabular-nums">{money(document.subtotal + document.vat)} / {money(document.total)}</span></div></div>}
        {!priceVisible && <p className="border-t border-border bg-muted/35 px-4 py-3 text-[10px] text-muted-foreground">Supplier prices and document totals are hidden for your current role.</p>}
      </section>
      {document.type === "Credit note" && <p className="rounded-sm border border-warning/25 bg-warning/5 px-3 py-2 text-xs leading-5 text-warning">Credit-note quantities start negative because returned goods reduce the pub’s on-hand stock.</p>}
    </fieldset>
  );
}

export default function DocumentReviewView() {
  const { data, role, reviewDrafts, ready, canDo, updateReviewDraft, saveReviewDraft, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers;
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const storedActiveDraft = reviewDrafts.find((draft) => draft.id === activeId) ?? reviewDrafts.find((draft) => draft.reviewStatus !== "Posted") ?? reviewDrafts[0];
  const activeDraft = useMemo(() => storedActiveDraft && storedActiveDraft.reviewStatus !== "Posted"
    ? { ...storedActiveDraft, document: { ...storedActiveDraft.document, lines: clearOtherSupplierMatches(storedActiveDraft.document.lines, data.products, storedActiveDraft.document.supplierId) } }
    : storedActiveDraft, [storedActiveDraft, data.products]);
  const priceVisible = canDo("view-prices");
  const canUpload = canDo("upload-any") || canDo("upload-delivery");
  const unsavedDraftCount = reviewDrafts.filter((draft) => !draft.reviewStatus || draft.reviewStatus === "Unsaved").length;
  const hasUnsavedDrafts = unsavedDraftCount > 0;
  const isUnsaved = activeDraft ? !activeDraft.reviewStatus || activeDraft.reviewStatus === "Unsaved" : false;
  const isPosted = activeDraft?.reviewStatus === "Posted";
  const hasUnmatched = activeDraft?.document.lines.some((line) => !line.productId) ?? false;
  const canApprove = canDo("approve") && !hasUnmatched && !isPosted;
  const impactLines = useMemo(() => activeDraft?.document.lines.filter((line) => line.productId && (line.credit || activeDraft.document.type !== "Invoice")) ?? [], [activeDraft]);
  const impact = activeDraft?.document.type === "Invoice" ? [] : impactLines;

  useEffect(() => {
    if (!hasUnsavedDrafts) return;
    const warnBeforeExit = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const confirmInternalNavigation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank") return;
      const nextUrl = new URL(anchor.href, window.location.href);
      if (nextUrl.origin !== window.location.origin || nextUrl.pathname === window.location.pathname) return;
      if (!window.confirm("This document has not been saved. Leave review and keep it unsaved?")) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("beforeunload", warnBeforeExit);
    window.document.addEventListener("click", confirmInternalNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeExit);
      window.document.removeEventListener("click", confirmInternalNavigation, true);
    };
  }, [hasUnsavedDrafts]);

  const updateDraft = (draft: UploadReviewDraft) => {
    updateReviewDraft(draft);
    setActiveId(draft.id);
  };

  const completeCurrent = (approve: boolean) => {
    if (!activeDraft) return;
    if (approve && hasUnmatched) return;
    const id = saveReviewDraft(activeDraft, approve);
    if (!id) {
      toast.error(approve ? "This role can’t approve stock movements" : "This role can’t add this document type");
      return;
    }
    const remaining = reviewDrafts.filter((draft) => draft.id !== activeDraft.id && (!draft.reviewStatus || draft.reviewStatus === "Unsaved"));
    setConfirmApprove(false);
    setActiveId(remaining[0]?.id ?? activeDraft.id);
    toast.success(approve ? "Approved and posted to stock" : "Draft saved", { description: remaining.length ? `${remaining.length} unsaved document${remaining.length === 1 ? " remains" : "s remain"} in this queue.` : approve ? `${siteName(activeDraft.document.siteId)} stock totals now reflect matched lines.` : "The document appears in the inbox as Uploaded." });
  };

  if (!ready) return <section className="grid min-h-72 place-items-center rounded-md border border-border bg-card text-sm text-muted-foreground">Loading your review…</section>;
  if (!reviewDrafts.length || !activeDraft) return <section className="grid min-h-[54vh] place-items-center rounded-md border border-border bg-card p-6 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><FileText size={20} /></span><h1 className="mt-4 font-heading text-2xl">No documents waiting for review</h1><p className="mt-2 text-sm text-muted-foreground">Upload paperwork or enter a document manually to start a review.</p><Button nativeButton={false} render={<Link href="/inbox?upload=1" />} className="mt-4 gap-2"><ArrowLeft size={14} /> Back to document inbox</Button></div></section>;
  if (!allowedSiteIds.includes(activeDraft.document.siteId)) return <section className="grid min-h-[54vh] place-items-center rounded-md border border-border bg-card p-6 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><ShieldCheck size={20} /></span><h1 className="mt-4 font-heading text-2xl">This review belongs to another site</h1><p className="mt-2 text-sm text-muted-foreground">Ask a Group Admin if you need access to {siteName(activeDraft.document.siteId)}.</p><Button nativeButton={false} render={<Link href="/inbox" />} variant="outline" className="mt-4 gap-2"><ArrowLeft size={14} /> Back to inbox</Button></div></section>;

  const document = activeDraft.document;
  const saveDisabled = isPosted || !canUpload || (role === "Bar Supervisor" && document.type !== "Delivery note");
  const activeIndex = reviewDrafts.findIndex((draft) => draft.id === activeDraft.id) + 1;
  const approvalBlockedReason = isPosted ? "This document is already posted." : hasUnmatched ? "Match every line to a catalogue product before posting." : !canDo("approve") ? "Your current role can’t approve or post stock movements." : undefined;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div className="min-w-0"><Button nativeButton={false} render={<Link href="/inbox" />} variant="ghost" size="sm" className="mb-2 -ml-2 h-8 gap-1.5 px-2 text-xs"><ArrowLeft size={14} /> Inbox</Button><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-primary">Document intake · {reviewDrafts.length > 1 ? `${activeIndex} of ${reviewDrafts.length}` : activeDraft.source === "scan" ? "review from scan" : activeDraft.source === "manual" ? "manual review" : "saved draft"}</p><h1 className="mt-1 font-heading text-3xl">Check before it reaches the ledger</h1><p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">Confirm the details and match each line to the catalogue. Nothing changes in stock until approval.</p></div><span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[10px] font-semibold ${isPosted ? "bg-success/10 text-success" : "bg-accent text-accent-foreground"}`}><ShieldCheck size={13} /> {isPosted ? "Posted · stock updated" : "Review only · no stock posted"}</span></section>

      {hasUnsavedDrafts && <div role="status" className="sticky top-[76px] z-10 flex items-center gap-2 rounded-md border border-warning/35 bg-warning/10 px-4 py-3 text-xs font-semibold text-warning shadow-sm"><AlertTriangle size={15} className="shrink-0" />{isUnsaved ? "Unsaved — this has not reached your inbox yet" : `Unsaved — ${unsavedDraftCount} ${unsavedDraftCount === 1 ? "draft has" : "drafts have"} not reached your inbox yet`}</div>}

      <div className={`grid min-w-0 gap-4 ${reviewDrafts.length > 1 ? "lg:grid-cols-[250px_minmax(0,1fr)]" : "grid-cols-1"}`}>
        {reviewDrafts.length > 1 && <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start"><h2 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Review queue · {formatQuantity(reviewDrafts.length)} files</h2><nav aria-label="Documents to review" className="flex flex-col gap-2">{reviewDrafts.map((draft, index) => {
          const status = draft.reviewStatus ?? "Unsaved";
          const statusTone = status === "Posted" ? "bg-success/10 text-success" : status === "Saved as draft" ? "bg-secondary text-secondary-foreground" : "bg-warning/10 text-warning";
          return <Button key={draft.id} type="button" variant="ghost" onClick={() => setActiveId(draft.id)} aria-current={draft.id === activeDraft.id ? "step" : undefined} className={`h-auto min-w-0 justify-start gap-3 rounded-sm border px-3 py-3 text-left ${draft.id === activeDraft.id ? "border-primary bg-accent/45" : "border-border bg-card hover:bg-muted/40"}`}><span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-primary">{formatQuantity(index + 1)}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{draft.filename}</span><span className="mt-1 block truncate text-[10px] text-muted-foreground">{suppliers.find((supplier) => supplier.id === draft.document.supplierId)?.name ?? "Supplier"}</span><span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold ${statusTone}`}>{status}</span></span>{draft.id === activeDraft.id && <Check size={14} className="shrink-0 text-primary" />}</Button>;
        })}</nav></aside>}

        <div className="min-w-0 space-y-4">
          {isPosted && <p className="rounded-sm border border-success/25 bg-success/5 px-3 py-2 text-xs leading-5 text-success">This document has already been posted. Its details are locked to protect the stock record.</p>}
          {hasUnmatched && !isPosted && <p className="rounded-sm border border-warning/30 bg-warning/5 px-3 py-2 text-xs leading-5 text-warning">At least one line is unmatched. Match every line to a catalogue product before stock can be posted; you can still save this draft.</p>}
          <ReviewEditor key={activeDraft.id} draft={activeDraft} products={data.products} sites={sites} suppliers={suppliers} priceVisible={priceVisible} role={role} allowedSiteIds={allowedSiteIds} readOnly={isPosted} onChange={updateDraft} />

          <section className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:-mx-8 lg:px-8"><div className="min-w-0"><p className="text-xs font-semibold">{reviewDrafts.length > 1 ? `${reviewDrafts.length} files kept in this queue` : "Ready for your decision"}</p><p className="mt-0.5 truncate text-[10px] text-muted-foreground">{document.type === "Invoice" ? "Invoices record supplier costs but don’t change stock quantities." : "Only matched product lines update on-hand quantities."}</p></div><div className="flex flex-wrap items-center justify-end gap-2"><Button type="button" variant="outline" disabled={saveDisabled} onClick={() => completeCurrent(false)}>Save as draft</Button><Button type="button" disabled={!canApprove} title={approvalBlockedReason} onClick={() => setConfirmApprove(true)}>Approve &amp; post to stock <ArrowRight size={14} /></Button></div></section>
          {!canDo("approve") && <p className="text-right text-[10px] text-muted-foreground">Your current role can review and save this document, but can’t approve or post stock movements.</p>}
          {saveDisabled && !isPosted && <p className="text-right text-[10px] text-muted-foreground">{role === "Bar Supervisor" ? "Bar Supervisors can save delivery notes only." : "Your current role can’t add documents."}</p>}
        </div>
      </div>

      <AlertDialog open={confirmApprove} onOpenChange={setConfirmApprove}>
        <AlertDialogContent className="max-h-[85vh] overflow-y-auto">
          <AlertDialogHeader><AlertDialogTitle>Post this stock movement?</AlertDialogTitle><AlertDialogDescription>{document.type === "Invoice" ? "This invoice will be approved without changing on-hand quantities." : `All matched lines will update ${siteName(document.siteId)} stock.`}</AlertDialogDescription></AlertDialogHeader>
          {document.type !== "Invoice" && <div className="max-h-56 space-y-2 overflow-y-auto rounded-sm border border-border bg-muted/30 p-3">{impact.length ? impact.map((line) => <div key={line.id} className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate font-medium">{line.description}</span><span className={`shrink-0 font-semibold tabular-nums ${line.credit || document.type === "Credit note" ? "text-destructive" : "text-success"}`}>{line.credit || document.type === "Credit note" ? "− Deduct" : "+ Add"} {formatQuantity(Math.abs(line.quantity))} {line.pack || "units"}</span></div>) : <p className="text-xs text-muted-foreground">No matched lines will change stock.</p>}</div>}
          {priceVisible && <div className="flex justify-between border-t border-border pt-3 text-sm"><span className="text-muted-foreground">Document total</span><strong className="tabular-nums">{money(document.total)}</strong></div>}
          <AlertDialogFooter><AlertDialogCancel>Keep editing</AlertDialogCancel><AlertDialogAction disabled={!canApprove} onClick={() => completeCurrent(true)}>Confirm and post</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
