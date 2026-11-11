"use client";

import { useState, type ChangeEvent, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, FilePlus2, FileText, Info, LoaderCircle, Plus, ScanLine, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { sites, suppliers, type DocumentLine, type DocumentType, type Product } from "@/lib/cellar-data";
import { money } from "@/lib/cellar-utils";
import { toast } from "sonner";

interface UploadItem {
  id: string;
  name: string;
  status: "Scanning" | "Ready" | "Added";
  progress: number;
  number: string;
  date: string;
  lines: DocumentLine[];
}

interface UploadDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const supplierProducts: Record<string, string[]> = {
  "greene-king": ["guinness", "landlord"],
  carlsberg: ["moretti", "coke", "tonic"],
  "matthew-clark": ["hendricks", "rioja", "white-wine"],
  booker: ["coke", "crisps", "napkins"],
  brakes: ["chips"],
  paynes: ["milk"],
};

function demoLines(supplierId: string, products: Product[], type: DocumentType, seed: number): DocumentLine[] {
  const ids = supplierProducts[supplierId] ?? [];
  const matched = ids.map((id, index) => products.find((product) => product.id === id)).filter((product): product is Product => Boolean(product)).slice(0, 2);
  const lines: DocumentLine[] = matched.map((product, index) => {
    const quantity = 2 + ((seed + index) % 3);
    const unitCost = product.cost;
    return { id: `line-${seed}-${index}`, description: product.name, productId: product.id, pack: product.pack, quantity, unitCost, lineTotal: Number((quantity * unitCost).toFixed(2)), credit: type === "Credit note" };
  });
  if (supplierId === "booker" && seed % 2 === 0) {
    lines.push({ id: `line-${seed}-unmatched`, description: "Seasonal tonic syrup", productId: null, pack: "6 × 70cl", quantity: 1, unitCost: 19.8, lineTotal: 19.8, credit: type === "Credit note" });
  }
  return lines;
}

export default function UploadDocumentDialog({ open, onOpenChange }: UploadDocumentDialogProps) {
  const router = useRouter();
  const { data, role, siteId, canDo, addDocument, approveDocument } = useCellarBook();
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [supplierId, setSupplierId] = useState("greene-king");
  const [targetSite, setTargetSite] = useState(siteId === "group" ? "leeds" : siteId);
  const [type, setType] = useState<DocumentType>("Delivery note");
  const [dragOver, setDragOver] = useState(false);

  const active = queue[activeIndex];
  const canApprove = canDo("approve");
  const canUpload = canDo("upload-any") || canDo("upload-delivery");
  const priceVisible = canDo("view-prices");
  const siteIds = role === "Site Manager" ? ["york"] : role === "Bar Supervisor" ? ["leeds"] : role === "Area Manager" || role === "Stock Taker" ? ["leeds", "york"] : sites.map((site) => site.id);
  const selectableSites = sites.filter((site) => siteIds.includes(site.id));
  const sum = active?.lines.reduce((total, line) => total + (type !== "Credit note" && line.credit ? -line.lineTotal : line.lineTotal), 0) ?? 0;

  const reset = () => {
    setQueue([]);
    setActiveIndex(0);
    setType("Delivery note");
    setSupplierId("greene-king");
    setTargetSite(siteId === "group" ? "leeds" : siteId);
  };

  const close = (nextOpen: boolean) => {
    if (!nextOpen) reset();
    onOpenChange(nextOpen);
  };

  const scan = (fileList: FileList | null) => {
    if (!fileList?.length) return;
    const unsupported = Array.from(fileList).filter((file) => !file.type.startsWith("image/") && file.type !== "application/pdf");
    if (unsupported.length) {
      toast.error("Choose a PDF or image", { description: `${unsupported[0].name} can’t be scanned here.` });
      return;
    }
    const start = Date.now();
    const nextItems = Array.from(fileList).map((file, index): UploadItem => ({
      id: `${start}-${index}`,
      name: file.name,
      status: "Scanning",
      progress: 8,
      number: `DEMO-${String(start + index).slice(-5)}`,
      date: new Date().toISOString().slice(0, 10),
      lines: demoLines(supplierId, data.products, type, index + start),
    }));
    setQueue(nextItems);
    setActiveIndex(0);
    let progress = 8;
    const interval = window.setInterval(() => {
      progress = Math.min(progress + 23, 100);
      setQueue((current) => current.map((item) => item.status === "Scanning" ? { ...item, progress } : item));
      if (progress === 100) {
        window.clearInterval(interval);
        window.setTimeout(() => setQueue((current) => current.map((item) => item.status === "Scanning" ? { ...item, status: "Ready" } : item)), 180);
      }
    }, 160);
  };

  const createManual = () => {
    const item: UploadItem = {
      id: `manual-${Date.now()}`,
      name: "Manual entry",
      status: "Ready",
      progress: 100,
      number: "",
      date: new Date().toISOString().slice(0, 10),
      lines: demoLines(supplierId, data.products, type, Date.now()).slice(0, 1),
    };
    setQueue([item]);
    setActiveIndex(0);
  };

  const patchActive = (patch: Partial<UploadItem>) => {
    if (!active) return;
    setQueue((current) => current.map((item, index) => index === activeIndex ? { ...item, ...patch } : item));
  };

  const updateLine = (lineId: string, patch: Partial<DocumentLine>) => {
    if (!active) return;
    const nextLines = active.lines.map((line) => {
      if (line.id !== lineId) return line;
      const product = patch.productId ? data.products.find((item) => item.id === patch.productId) : undefined;
      const updated = { ...line, ...patch, ...(product ? { description: product.name, pack: product.pack, unitCost: product.cost } : {}) };
      updated.lineTotal = Number((updated.quantity * updated.unitCost).toFixed(2));
      return updated;
    });
    patchActive({ lines: nextLines });
  };

  const addLine = () => {
    if (!active) return;
    patchActive({ lines: [...active.lines, { id: `new-${Date.now()}`, description: "New line item", productId: null, pack: "", quantity: 1, unitCost: 0, lineTotal: 0, credit: type === "Credit note" }] });
  };

  const saveCurrent = (approve: boolean) => {
    if (!active) return;
    const id = addDocument({ type, supplierId, siteId: targetSite, number: active.number || `MAN-${Date.now().toString().slice(-5)}`, lines: active.lines, date: active.date });
    if (approve && canApprove) approveDocument(id);
    toast.success(approve && canApprove ? "Document approved and added to stock" : "Document saved for review", { description: `${active.number || active.name} · ${active.lines.length} line items` });
    const nextQueue = queue.map((item, index) => index === activeIndex ? { ...item, status: "Added" as const } : item);
    const nextIndex = nextQueue.findIndex((item) => item.status === "Ready");
    if (nextIndex === -1) {
      close(false);
      router.push(`/documents/${id}`);
    } else {
      setQueue(nextQueue);
      setActiveIndex(nextIndex);
    }
  };

  const onInput = (event: ChangeEvent<HTMLInputElement>) => scan(event.currentTarget.files);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    scan(event.dataTransfer.files);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92dvh] max-w-4xl gap-0 overflow-y-auto p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border px-5 py-4 pr-12 sm:px-6">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-primary"><ScanLine size={14} /> Intake desk</div>
          <DialogTitle className="font-heading text-[26px]">Add supplier paperwork</DialogTitle>
          <DialogDescription>Upload a note or invoice, then check the extracted lines before they reach the ledger.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-0 lg:grid-cols-[minmax(240px,0.8fr)_minmax(0,1.2fr)]">
          <div className="border-b border-border p-5 lg:border-r lg:border-b-0 sm:p-6">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="upload-type">Document type</Label><Select value={type} onValueChange={(value) => { if (value) { const nextType = value as DocumentType; setType(nextType); if (active) patchActive({ lines: active.lines.map((line) => ({ ...line, credit: nextType === "Credit note" })) }); } }}><SelectTrigger id="upload-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(canDo("upload-any") ? ["Delivery note", "Credit note", "Invoice"] : ["Delivery note"]).map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-1.5"><Label htmlFor="upload-site">Pub site</Label><Select value={targetSite} onValueChange={(value) => { if (value) { setTargetSite(value); const available = suppliers.filter((supplier) => supplier.sites.includes(value)); if (!available.some((supplier) => supplier.id === supplierId)) setSupplierId(available[0]?.id ?? suppliers[0].id); } }}><SelectTrigger id="upload-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{selectableSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent></Select></div>
              </div>
              <div className="space-y-1.5"><Label htmlFor="upload-supplier">Supplier</Label><Select value={supplierId} onValueChange={(value) => { if (value) { setSupplierId(value); if (active) patchActive({ lines: demoLines(value, data.products, type, Date.now()) }); } }}><SelectTrigger id="upload-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.filter((supplier) => supplier.sites.includes(targetSite)).map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div>

              {queue.length === 0 ? <div onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop} className={`rounded-md border border-dashed p-5 text-center transition-colors ${dragOver ? "border-primary bg-accent/50" : "border-border bg-background"}`}>
                <span className="mx-auto grid size-11 place-items-center rounded-full bg-secondary text-primary"><UploadCloud size={21} /></span>
                <p className="mt-3 text-sm font-semibold">Drop your documents here</p>
                <p className="mt-1 text-xs text-muted-foreground">PDF, JPG or PNG · add more than one</p>
                <label className="mt-4 inline-flex cursor-pointer items-center justify-center rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90">Choose files<input className="sr-only" type="file" multiple accept="application/pdf,image/*" onChange={onInput} /></label>
                <div className="mt-3 flex justify-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted"><Camera size={14} /> Take photo<input className="sr-only" type="file" accept="image/*" capture="environment" onChange={onInput} /></label>
                  <Button type="button" variant="ghost" size="sm" className="h-9 gap-1.5 text-xs" onClick={createManual}><FilePlus2 size={14} /> Enter manually</Button>
                </div>
              </div> : <div className="space-y-2">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold">Upload queue</p><label className="cursor-pointer text-xs font-semibold text-primary hover:underline">Add files<input className="sr-only" type="file" multiple accept="application/pdf,image/*" onChange={onInput} /></label></div>
                {queue.map((item, index) => <button key={item.id} type="button" onClick={() => setActiveIndex(index)} className={`w-full rounded-md border p-3 text-left ${activeIndex === index ? "border-primary/35 bg-accent/30" : "border-border bg-card"}`}>
                  <span className="flex min-w-0 items-center gap-2"><FileText size={15} className="shrink-0 text-primary" /><span className="min-w-0 flex-1 truncate text-xs font-medium">{item.name}</span>{item.status === "Ready" ? <Check size={15} className="shrink-0 text-success" /> : item.status === "Added" ? <Check size={15} className="shrink-0 text-muted-foreground" /> : <LoaderCircle size={14} className="shrink-0 animate-spin text-primary" />}</span>
                  {item.status === "Scanning" && <span className="mt-2 block h-1 overflow-hidden rounded-full bg-secondary"><span className="block h-full bg-primary transition-[width] duration-200" style={{ width: `${item.progress}%` }} /></span>}
                  <span className="mt-1 block text-[10px] text-muted-foreground">{item.status === "Scanning" ? `Demo scan · ${item.progress}%` : item.status === "Added" ? "Added to inbox" : "Ready to review"}</span>
                </button>)}
                <Button type="button" variant="outline" size="sm" className="w-full gap-1.5" onClick={createManual}><FilePlus2 size={14} /> Start a manual entry</Button>
              </div>}
              <div className="rounded-md border border-info/25 bg-info/5 p-3">
                <p className="flex items-center gap-2 text-xs font-semibold text-info"><Info size={14} /> Demo extraction</p>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">This preview creates example line items only. Connect a document AI service before using real supplier paperwork.</p>
              </div>
            </div>
          </div>

          <div className="min-w-0 p-5 sm:p-6">
            {!active ? <div className="flex min-h-[300px] flex-col items-center justify-center text-center"><span className="grid size-12 place-items-center rounded-full bg-secondary text-primary"><ScanLine size={22} /></span><p className="mt-3 text-sm font-semibold">Your review appears here</p><p className="mt-1 max-w-[240px] text-xs leading-5 text-muted-foreground">Add a file or choose manual entry to check the supplier details and quantities.</p></div> : active.status === "Scanning" ? <div className="flex min-h-[300px] flex-col items-center justify-center text-center"><LoaderCircle size={24} className="animate-spin text-primary" /><p className="mt-3 font-semibold">Reading {active.name}</p><p className="mt-1 text-xs text-muted-foreground">Preparing example supplier lines…</p></div> : <div className="space-y-4">
              <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-success">Extraction ready</p><h3 className="mt-1 font-heading text-[22px]">Review before saving</h3></div><span className="max-w-[170px] truncate rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground">{active.name}</span></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="doc-number">Document number</Label><Input id="doc-number" value={active.number} onChange={(event) => patchActive({ number: event.target.value })} placeholder="e.g. GK-88214" /></div>
                <div className="space-y-1.5"><Label htmlFor="doc-date">Document date</Label><Input id="doc-date" type="date" value={active.date} onChange={(event) => patchActive({ date: event.target.value })} /></div>
              </div>
              <div className="overflow-hidden rounded-md border border-border">
                <div className={`grid grid-cols-[minmax(0,1fr)_58px_28px] gap-2 bg-muted/70 px-3 py-2 text-[9px] font-semibold uppercase tracking-[0.1em] text-muted-foreground ${priceVisible ? "sm:grid-cols-[minmax(0,1fr)_58px_90px_78px_82px_28px]" : "sm:grid-cols-[minmax(0,1fr)_58px_90px_28px]"}`}>
                  <span>Product · pack</span><span>Qty</span><span className="hidden sm:block">Match</span>{priceVisible && <><span className="hidden sm:block">Unit cost</span><span className="hidden sm:block">Line total</span></>}<span />
                </div>
                <div className="divide-y divide-border">
                  {active.lines.map((line) => <div key={line.id} className={`grid grid-cols-[minmax(0,1fr)_58px_28px] items-center gap-2 px-3 py-2.5 ${priceVisible ? "sm:grid-cols-[minmax(0,1fr)_58px_90px_78px_82px_28px]" : "sm:grid-cols-[minmax(0,1fr)_58px_90px_28px]"}`}>
                    <div className="min-w-0"><p className="truncate text-xs font-semibold">{line.description}</p><p className="truncate text-[10px] text-muted-foreground">{line.pack || "Pack size not set"}<span className="ml-1 text-warning">{line.productId ? "" : "· unmatched"}</span></p><label className="mt-1 inline-flex items-center gap-1.5 text-[10px] text-muted-foreground"><Checkbox aria-label={`Mark ${line.description} as a credit line`} checked={line.credit} disabled={type === "Credit note"} onCheckedChange={(checked) => updateLine(line.id, { credit: checked === true })} /> Credit line</label><div className="mt-2 flex min-w-0 items-center gap-2 sm:hidden"><Select value={line.productId ?? "unmatched"} onValueChange={(value) => updateLine(line.id, { productId: value === "unmatched" ? null : value })}><SelectTrigger aria-label={`Match ${line.description}`} className={`h-7 min-w-0 flex-1 px-1.5 text-[10px] ${line.productId ? "border-border" : "border-warning/40 text-warning"}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unmatched">Unmatched</SelectItem>{data.products.map((product) => <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>)}</SelectContent></Select>{priceVisible && <Input aria-label={`Unit cost for ${line.description}`} className="h-7 w-[76px] shrink-0 px-1.5 text-[10px] tabular-nums" type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => updateLine(line.id, { unitCost: Number(event.target.value) })} />}</div></div>
                    <Input aria-label={`Quantity for ${line.description}`} className="h-8 px-2 text-xs tabular-nums" type="number" min="0" step="0.1" value={line.quantity} onChange={(event) => updateLine(line.id, { quantity: Number(event.target.value) })} />
                    <div className="hidden min-w-0 sm:block"><Select value={line.productId ?? "unmatched"} onValueChange={(value) => updateLine(line.id, { productId: value === "unmatched" ? null : value })}><SelectTrigger aria-label={`Match ${line.description}`} className={`h-8 w-full min-w-0 px-1.5 text-[10px] ${line.productId ? "border-border" : "border-warning/40 text-warning"}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unmatched">Unmatched</SelectItem>{data.products.map((product) => <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>)}</SelectContent></Select></div>
                    {priceVisible && <><Input aria-label={`Unit cost for ${line.description}`} className="hidden h-8 px-1.5 text-[10px] tabular-nums sm:block" type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => updateLine(line.id, { unitCost: Number(event.target.value) })} /><span className="hidden truncate text-right text-[10px] font-semibold tabular-nums sm:block">{money(line.lineTotal)}</span></>}
                    <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${line.description}`} onClick={() => patchActive({ lines: active.lines.filter((item) => item.id !== line.id) })}><Trash2 size={14} /></Button>
                  </div>)}
                </div>
                <button type="button" onClick={addLine} className="flex w-full items-center gap-1.5 border-t border-border px-3 py-2 text-xs font-semibold text-primary hover:bg-muted/60"><Plus size={14} /> Add line item</button>
              </div>
              {priceVisible && <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2.5 text-xs"><span className="text-muted-foreground">Estimated total including VAT</span><span className="font-semibold tabular-nums">{money(sum * 1.2)}</span></div>}
              {type === "Credit note" && <p className="rounded-md border border-warning/25 bg-warning/5 px-3 py-2 text-xs leading-5 text-warning">On approval, matched quantities will be deducted from this site’s on-hand stock.</p>}
            </div>}
          </div>
        </div>

        <DialogFooter className="gap-2 px-5 py-3 sm:px-6">
          <Button type="button" variant="outline" onClick={() => close(false)}>Cancel</Button>
          {active && <Button type="button" variant="outline" disabled={active.status !== "Ready" || !canUpload || active.lines.length === 0} onClick={() => saveCurrent(false)}>Save for review</Button>}
          {active && canApprove && <Button type="button" disabled={active.status !== "Ready" || active.lines.length === 0} onClick={() => saveCurrent(true)}>Approve &amp; post to stock</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
