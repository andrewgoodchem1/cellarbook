"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, ClipboardCheck, Download, FileText, MessageSquare, Pencil, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import CellarStatus from "@/components/cellar-book/CellarStatus";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { productLabel, type CellarDocument, type DocumentLine } from "@/lib/cellar-data";
import { dateLabel, downloadCsv, money, supplierName as getSupplierName } from "@/lib/cellar-utils";
import { toast } from "sonner";

function signedLineAmount(line: DocumentLine, type: CellarDocument["type"]) {
  if (type === "Invoice") return 0;
  return line.credit || type === "Credit note" ? -Math.abs(line.lineTotal) : Math.abs(line.lineTotal);
}

export default function DocumentDetailView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, siteId, role, canDo, approveDocument, setDocumentStatus, updateDocument, addComment, deleteDocument, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers;
  const supplierName = (supplierId: string) => getSupplierName(supplierId, suppliers);
  const document = data.documents.find((item) => item.id === id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CellarDocument | null>(document ?? null);
  const [comment, setComment] = useState("");
  const [confirmApprove, setConfirmApprove] = useState(false);
  const showPrices = canDo("view-prices");
  const editable = Boolean(document && (canDo("edit") || canDo("approve") || canDo("upload-any") || (document.type === "Delivery note" && canDo("upload-delivery"))));
  const manager = canDo("approve");
  const mayViewDocument = Boolean(document && allowedSiteIds.includes(document.siteId) && (siteId === "group" || document.siteId === siteId));

  useEffect(() => {
    if (document) setDraft(document);
  }, [document]);

  const lines = editing && draft ? draft.lines : document?.lines ?? [];
  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + (document ? signedLineAmount(line, document.type) : line.lineTotal), 0), [lines, document]);
  if (!document || !mayViewDocument) return <div className="grid min-h-[55vh] place-items-center rounded-md border border-border bg-card px-5 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><FileText size={20} /></span><h2 className="mt-4 font-heading text-2xl">{document ? "This document is outside the selected pub" : "This document isn’t in the inbox"}</h2><p className="mt-1 text-sm text-muted-foreground">{document ? "Choose the document’s pub in the pub selector if it is assigned to you." : "It may have been removed from the inbox."}</p><Button nativeButton={false} render={<Link href="/inbox" />} variant="outline" className="mt-4 gap-2"><ArrowLeft size={15} /> Back to inbox</Button></div></div>;

  const siteNameForDoc = sites.find((site) => site.id === document.siteId)?.name ?? "Unknown pub";
  const supplier = suppliers.find((item) => item.id === document.supplierId);
  const mismatches = document.lines.filter((line) => !line.productId).length;
  const varianceLines = document.lines.filter((line) => {
    if (!line.productId) return false;
    const currentCost = data.products.find((product) => product.id === line.productId)?.cost;
    return currentCost !== undefined && Math.abs((line.unitCost - currentCost) / currentCost) * 100 > data.threshold;
  });
  const quantityImpact = document.type === "Invoice" ? 0 : document.lines.reduce((sum, line) => sum + (line.credit || document.type === "Credit note" ? -Math.abs(line.quantity) : Math.abs(line.quantity)), 0);
  const valueImpact = document.lines.reduce((sum, line) => sum + signedLineAmount(line, document.type), 0);
  const movementText = quantityImpact < 0 ? `−${Math.abs(quantityImpact)} units` : quantityImpact > 0 ? `+${quantityImpact} units` : "No quantity change";
  const valueMovementText = valueImpact < 0 ? `−${money(Math.abs(valueImpact))}` : `+${money(valueImpact)}`;

  const updateDraftLine = (lineId: string, patch: Partial<DocumentLine>) => {
    if (!draft) return;
    const nextLines = draft.lines.map((line) => {
      if (line.id !== lineId) return line;
      const product = patch.productId ? data.products.find((item) => item.id === patch.productId) : undefined;
      const next = { ...line, ...patch, ...(product ? { description: productLabel(product), pack: product.pack, unitCost: product.cost } : {}) };
      next.lineTotal = Number((next.quantity * next.unitCost).toFixed(2));
      return next;
    });
    const nextSubtotal = Number(nextLines.reduce((sum, line) => sum + signedLineAmount(line, draft.type), 0).toFixed(2));
    setDraft({ ...draft, lines: nextLines, subtotal: nextSubtotal, vat: Number((nextSubtotal * 0.2).toFixed(2)), total: Number((nextSubtotal * 1.2).toFixed(2)) });
  };

  const saveEdit = () => {
    if (!draft) return;
    updateDocument(draft);
    setEditing(false);
    toast.success("Document changes saved", { description: "The saved lines will be used when the stock movement is approved." });
  };

  const exportDocument = () => downloadCsv(`${document.number.toLowerCase()}.csv`, showPrices ? [["Document", document.number], ["Date", dateLabel(document.date)], ["Type", document.type], ["Supplier", supplierName(document.supplierId)], ["Site", siteNameForDoc], [], ["Product", "Pack", "Quantity", "Unit cost", "Line total", "Matched"], ...document.lines.map((line) => [line.description, line.pack, line.quantity, line.unitCost.toFixed(2), line.lineTotal.toFixed(2), line.productId ? "Yes" : "No"]), [], ["Subtotal", document.subtotal.toFixed(2)], ["VAT", document.vat.toFixed(2)], ["Total", document.total.toFixed(2)]] : [["Document", document.number], ["Date", dateLabel(document.date)], ["Type", document.type], ["Supplier", supplierName(document.supplierId)], ["Site", siteNameForDoc], [], ["Product", "Pack", "Quantity", "Matched"], ...document.lines.map((line) => [line.description, line.pack, line.quantity, line.productId ? "Yes" : "No"]) ]);

  const submitComment = () => {
    if (!comment.trim()) return;
    addComment(document.id, `${role}: ${comment.trim()}`);
    setComment("");
    toast.success("Note added to the audit trail");
  };

  const removeDocument = () => {
    deleteDocument(document.id);
    toast.success("Document removed from the inbox");
    router.push("/inbox");
  };

  return (
    <div className="space-y-5">
      <Link href="/inbox" className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> Back to inbox</Link>
      <section className="flex flex-col gap-4 rounded-md border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><CellarStatus status={document.status} /><span className="text-xs text-muted-foreground">{document.type}</span></div><h2 className="mt-2 truncate font-heading text-3xl sm:text-4xl">{document.number}</h2><p className="mt-1 truncate text-sm text-muted-foreground">{supplier?.name ?? "Unknown supplier"} <span className="mx-1">·</span> {siteNameForDoc}</p><p className="mt-2 text-xs text-muted-foreground">Document date {dateLabel(document.date)} <span className="mx-1">·</span> delivery {dateLabel(document.deliveryDate)} <span className="mx-1">·</span> uploaded by {document.uploadedBy}</p>{editing && draft && <div className="mt-4 grid max-w-2xl gap-2 sm:grid-cols-2"><Input aria-label="Document number" value={draft.number} onChange={(event) => setDraft({ ...draft, number: event.target.value })} /><Input aria-label="Document date" type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /><Input aria-label="Delivery date" type="date" value={draft.deliveryDate} onChange={(event) => setDraft({ ...draft, deliveryDate: event.target.value })} /><Select value={draft.supplierId} onValueChange={(value) => value && setDraft({ ...draft, supplierId: value })}><SelectTrigger aria-label="Supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.filter((item) => !item.archived || item.id === draft.supplierId).map((item) => <SelectItem key={item.id} value={item.id}>{item.name}{item.archived ? " · removed" : ""}</SelectItem>)}</SelectContent></Select><Select value={draft.siteId} onValueChange={(value) => value && setDraft({ ...draft, siteId: value })}><SelectTrigger aria-label="Pub site" className="w-full sm:col-span-2"><SelectValue /></SelectTrigger><SelectContent>{sites.filter((item) => allowedSiteIds.includes(item.id)).map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · {item.town}</SelectItem>)}</SelectContent></Select></div>}</div>
        <div className="flex flex-wrap gap-2">
          {editable && !editing && <Button variant="outline" className="h-9 gap-1.5" onClick={() => { setDraft(document); setEditing(true); }}><Pencil size={14} /> Edit</Button>}
          {canDo("stock-take") && document.status !== "Approved" && <Button variant="outline" className="h-9 gap-1.5" onClick={() => { addComment(document.id, "Stock Taker: matched lines checked; ready for manager approval."); toast.success("Document marked as checked", { description: "It remains out of the ledger until an approver posts it." }); }}><ClipboardCheck size={14} /> Mark checked</Button>}
          {editing && <><Button variant="outline" className="h-9" onClick={() => { setDraft(document); setEditing(false); }}>Cancel edit</Button><Button className="h-9 gap-1.5" onClick={saveEdit}><Check size={15} /> Save changes</Button></>}
          <Button variant="outline" className="h-9 gap-1.5" onClick={exportDocument}><Download size={14} /> CSV</Button>
          {manager && document.status !== "Approved" && <Button className="h-9 gap-1.5" onClick={() => setConfirmApprove(true)}><CheckCircle2 size={15} /> Approve</Button>}
          {manager && document.status !== "Disputed" && document.status !== "Approved" && <Button variant="outline" className="h-9 gap-1.5 text-destructive" onClick={() => { setDocumentStatus(document.id, "Disputed"); toast.error("Document marked as disputed", { description: "It stays out of the stock ledger until reviewed." }); }}><ShieldAlert size={14} /> Dispute</Button>}
          {role === "Group Admin" && <AlertDialog><AlertDialogTrigger render={<Button variant="ghost" size="icon" aria-label="Delete document" className="text-muted-foreground hover:text-destructive" />}><Trash2 size={16} /></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this document?</AlertDialogTitle><AlertDialogDescription>{document.number} will be removed from the inbox. Approved stock movements stay in the ledger.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep document</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={removeDocument}>Delete document</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}
        </div>
      </section>

      {mismatches > 0 && <div className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 p-3.5 text-sm"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" /><p><span className="font-semibold">{mismatches} unmatched line{mismatches === 1 ? "" : "s"}.</span> <span className="text-muted-foreground">Match each line to a catalogue product before approving.</span></p></div>}
      {varianceLines.length > 0 && showPrices && <div className="flex items-start gap-3 rounded-md border border-warning/30 bg-warning/5 p-3.5 text-sm"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" /><p><span className="font-semibold">Price change over {data.threshold}%.</span> <span className="text-muted-foreground">{varianceLines.map((line) => line.description).join(", ")} differs from its last catalogue cost.</span></p></div>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.6fr)]">
        <section className="min-w-0 rounded-md border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Supplier line items</p><h3 className="mt-1 font-heading text-[22px]">Matched stock movement</h3></div><span className="rounded-sm bg-secondary px-2 py-1 text-[10px] font-semibold">{lines.length} lines</span></div>
          <div className="divide-y divide-border">
            {lines.map((line) => {
              const product = line.productId ? data.products.find((item) => item.id === line.productId) : undefined;
              const delta = product ? ((line.unitCost - product.cost) / product.cost) * 100 : 0;
              return <div key={line.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_62px] gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_72px_105px_105px] sm:items-center sm:px-5">
                <div className={`min-w-0 ${editing ? "col-span-full" : ""}`}><p className="truncate text-sm font-semibold">{line.description}</p><p className="truncate text-xs text-muted-foreground">{line.pack} <span className="mx-1">·</span> {line.productId ? <span className="text-success">Matched to {product?.name ?? "catalogue"}</span> : <span className="text-warning">Needs a product match</span>}{line.credit && <span className="ml-1 text-warning">· credit line</span>}</p>{editing && draft && <label className="mt-1 inline-flex items-center gap-1.5 text-[10px] text-muted-foreground"><Checkbox checked={line.credit} disabled={draft.type === "Credit note"} aria-label={`Mark ${line.description} as a credit line`} onCheckedChange={(checked) => updateDraftLine(line.id, { credit: checked === true })} /> Credit line</label>}{showPrices && (editing ? <Input type="number" min="0" step="0.01" aria-label={`Unit cost for ${line.description}`} className="mt-1 h-7 w-28 px-2 text-xs tabular-nums sm:hidden" value={line.unitCost} onChange={(event) => updateDraftLine(line.id, { unitCost: Number(event.target.value) })} /> : <span className="mt-1 block text-[10px] text-muted-foreground sm:hidden">Unit cost {money(line.unitCost)}</span>)}
                  {editing && <Select value={line.productId ?? "unmatched"} onValueChange={(value) => updateDraftLine(line.id, { productId: value === "unmatched" ? null : value })}><SelectTrigger aria-label={`Match ${line.description}`} multiline className="mt-2 w-full text-xs"><SelectValue /></SelectTrigger><SelectContent wide alignItemWithTrigger={false}><SelectItem value="unmatched">Unmatched</SelectItem>{data.products.filter((item) => !item.recipeId && (!item.archived || item.id === line.productId)).map((item) => <SelectItem value={item.id} key={item.id}>{item.name}{item.archived ? " · removed" : ""}</SelectItem>)}</SelectContent></Select>}
                </div>
                <div className="text-right sm:text-center"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground sm:hidden">Qty</span>{editing ? <Input type="number" min="0" step="0.1" aria-label={`Quantity for ${line.description}`} className="h-8 w-[62px] px-2 text-right text-xs" value={formatQuantity(line.quantity)} onChange={(event) => updateDraftLine(line.id, { quantity: Number(event.target.value) })} /> : <span className="text-sm font-semibold tabular-nums">{formatQuantity(line.quantity)}</span>}</div>
                <div className="hidden text-right sm:block"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground">Unit cost</span>{showPrices ? editing ? <Input type="number" min="0" step="0.01" aria-label={`Unit cost for ${line.description}`} className="h-8 text-right text-xs tabular-nums" value={line.unitCost} onChange={(event) => updateDraftLine(line.id, { unitCost: Number(event.target.value) })} /> : <span className={`text-sm font-medium tabular-nums ${Math.abs(delta) > data.threshold ? delta > 0 ? "text-destructive" : "text-success" : ""}`}>{money(line.unitCost)}{product && Math.abs(delta) > data.threshold && <span className="ml-1 text-[10px]">{delta > 0 ? "+" : ""}{delta.toFixed(2)}%</span>}</span> : <span className="text-sm text-muted-foreground">Hidden</span>}</div>
                <div className="text-right"><span className="block text-[9px] uppercase tracking-wide text-muted-foreground sm:hidden">Line total</span><span className="text-sm font-semibold tabular-nums">{showPrices ? money(line.lineTotal) : `${formatQuantity(line.quantity)} units`}</span></div>
              </div>;
            })}
          </div>
          {editing && <button type="button" onClick={() => draft && setDraft({ ...draft, lines: [...draft.lines, { id: `line-${Date.now()}`, description: "New product line", productId: null, pack: "", quantity: 1, unitCost: 0, lineTotal: 0, credit: document.type === "Credit note" }] })} className="flex w-full items-center gap-2 border-t border-border px-5 py-3 text-xs font-semibold text-primary hover:bg-muted/40"><Plus size={14} /> Add line item</button>}
          {showPrices && <div className="border-t border-border bg-muted/30 px-4 py-4 sm:px-5"><div className="ml-auto max-w-[270px] space-y-2 text-xs"><div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{money(editing && draft ? draft.subtotal : document.subtotal)}</span></div><div className="flex justify-between"><span className="text-muted-foreground">VAT</span><span className="tabular-nums">{money(editing && draft ? draft.vat : document.vat)}</span></div><div className="flex justify-between border-t border-border pt-2 text-sm font-bold"><span>Total</span><span className="tabular-nums">{money(editing && draft ? draft.total : document.total)}</span></div><p className="flex items-center justify-end gap-1.5 pt-1 text-[10px] text-success"><CheckCircle2 size={12} /> {Math.abs(subtotal - (editing && draft ? draft.subtotal : document.subtotal)) < 0.01 ? "Line totals reconcile" : "Line totals need checking"}</p></div></div>}
        </section>

        <aside className="space-y-5">
          <section className="rounded-md border border-border bg-card p-4 sm:p-5"><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Document record</p><div className="mt-3 space-y-3 text-xs"><div className="flex justify-between gap-3"><span className="text-muted-foreground">Supplier account</span><span className="truncate font-semibold">{document.accountNumber ?? supplier?.accountNumber ?? "—"}</span></div><div className="flex justify-between gap-3"><span className="text-muted-foreground">Pub</span><span className="truncate font-semibold">{siteNameForDoc}</span></div><div className="flex justify-between gap-3"><span className="text-muted-foreground">Delivery date</span><span className="font-semibold tabular-nums">{dateLabel(document.deliveryDate)}</span></div><div className="flex justify-between gap-3"><span className="text-muted-foreground">Uploaded by</span><span className="truncate font-semibold">{document.uploadedBy}</span></div><div className="flex justify-between gap-3"><span className="text-muted-foreground">Stock movement</span><span className={`font-semibold ${quantityImpact < 0 ? "text-warning" : "text-success"}`}>{movementText}</span></div>{showPrices && valueImpact !== 0 && <div className="flex justify-between gap-3"><span className="text-muted-foreground">Value movement</span><span className="font-semibold tabular-nums">{valueMovementText}</span></div>}</div></section>

          <section className="rounded-md border border-border bg-card p-4 sm:p-5"><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Audit trail</p><div className="mt-4 space-y-4">
            <div className="flex gap-3"><span className="mt-1 size-2 shrink-0 rounded-full bg-success ring-4 ring-success/10" /><div className="min-w-0"><p className="text-xs font-semibold">Uploaded by {document.uploadedBy}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{dateLabel(document.date)} · {document.status === "Approved" ? "Document received" : "Awaiting review"}</p></div></div>
            {document.auditTrail?.length ? document.auditTrail.map((entry, index) => <div key={`${entry.timestamp}-${index}`} className="flex gap-3"><span className={`mt-1 size-2 shrink-0 rounded-full ring-4 ${entry.action.includes("Approved") ? "bg-primary ring-primary/10" : "bg-info ring-info/10"}`} /><div className="min-w-0"><p className="text-xs font-semibold">{entry.action} · {entry.actor}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{dateLabel(entry.timestamp.slice(0, 10))} · {entry.timestamp.slice(11, 16)}</p></div></div>) : <div className="flex gap-3"><span className={`mt-1 size-2 shrink-0 rounded-full ring-4 ${document.status === "Approved" ? "bg-primary ring-primary/10" : "bg-warning ring-warning/10"}`} /><div className="min-w-0"><p className="text-xs font-semibold">{document.status === "Approved" ? "Stock movement posted" : document.status === "Disputed" ? "Marked for supplier follow-up" : "Review is still open"}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{document.status === "Approved" ? `Applied to ${siteNameForDoc}` : "No stock change until approval"}</p></div></div>}
            {document.comments.map((note, index) => <div key={`${index}-${note}`} className="flex gap-3"><span className="mt-1 size-2 shrink-0 rounded-full bg-info ring-4 ring-info/10" /><p className="min-w-0 text-xs leading-5"><span className="font-semibold">Note</span><span className="block text-muted-foreground">{note}</span></p></div>)}
          </div><div className="mt-4 border-t border-border pt-3"><div className="flex gap-2"><Input aria-label="Add a note to the audit trail" value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Add a note…" className="h-9 min-w-0 flex-1 text-xs" onKeyDown={(event) => { if (event.key === "Enter") submitComment(); }} /><Button size="icon" aria-label="Add note" disabled={!comment.trim()} onClick={submitComment} className="size-9 shrink-0"><MessageSquare size={15} /></Button></div></div></section>
        </aside>
      </div>

      <AlertDialog open={confirmApprove} onOpenChange={setConfirmApprove}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Post this movement to stock?</AlertDialogTitle><AlertDialogDescription>{quantityImpact < 0 ? `${Math.abs(quantityImpact)} matched units, including marked credit lines, will come off the ${siteNameForDoc} ledger` : quantityImpact > 0 ? `${quantityImpact} matched units will be added to the ${siteNameForDoc} ledger` : "This document will be approved without changing on-hand quantities"}{showPrices && valueImpact !== 0 ? ` · value movement ${valueMovementText}` : ""}. Unmatched lines remain visible for follow-up.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Go back</AlertDialogCancel><AlertDialogAction onClick={() => { approveDocument(document.id); setConfirmApprove(false); toast.success("Approved and posted to stock", { description: `${siteNameForDoc} ledger and dashboard totals have been updated.` }); }}>Approve document</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
