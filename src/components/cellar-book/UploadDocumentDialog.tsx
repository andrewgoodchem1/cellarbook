"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Camera, Check, FilePlus2, FileText, ImagePlus, Info, LoaderCircle, ScanLine, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import type { DocumentType, UploadReviewDraft } from "@/lib/cellar-data";
import { createReviewDraft } from "@/lib/cellar-upload";
import { toast } from "sonner";

interface SelectedFile {
  id: string;
  file: File;
  preview: string | null;
}

interface ScanCard {
  id: string;
  name: string;
  status: "Uploaded" | "Scanning" | "Extracted";
  progress: number;
}

interface UploadDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const documentTypes: DocumentType[] = ["Delivery note", "Credit note", "Invoice"];

export default function UploadDocumentDialog({ open, onOpenChange }: UploadDocumentDialogProps) {
  const router = useRouter();
  const { data, role, siteId, lastSupplierId, setLastSupplierId, setReviewDrafts, canDo } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers;
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [scanCards, setScanCards] = useState<ScanCard[]>([]);
  const [supplierId, setSupplierId] = useState(lastSupplierId);
  const [targetSite, setTargetSite] = useState(siteId === "group" ? "leeds" : siteId);
  const [type, setType] = useState<DocumentType>("Delivery note");
  const [dragOver, setDragOver] = useState(false);
  const [scanning, setScanning] = useState(false);
  const previewUrls = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const canUpload = canDo("upload-any") || canDo("upload-delivery");
  const isSupervisor = role === "Bar Supervisor";
  const allowedSiteIds = role === "Site Manager" ? ["york"] : isSupervisor ? ["leeds"] : role === "Area Manager" || role === "Stock Taker" ? ["leeds", "york"] : sites.map((site) => site.id);
  const selectableSites = sites.filter((site) => allowedSiteIds.includes(site.id));

  useEffect(() => {
    if (!open) return;
    setSupplierId(lastSupplierId);
    setTargetSite(allowedSiteIds.includes(siteId) ? siteId : selectableSites[0]?.id ?? "leeds");
    setType("Delivery note");
  }, [open, lastSupplierId, siteId, role]);

  useEffect(() => () => previewUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const addFiles = (incoming: FileList | File[]) => {
    const nextFiles = Array.from(incoming);
    if (!nextFiles.length) return;
    const unsupported = nextFiles.find((file) => !file.type.startsWith("image/") && file.type !== "application/pdf");
    if (unsupported) {
      toast.error("Choose an image or PDF", { description: `${unsupported.name} isn’t a supported document type.` });
      return;
    }
    const selected = nextFiles.map((file, index): SelectedFile => {
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      if (preview) previewUrls.current.push(preview);
      return { id: `${Date.now()}-${index}-${file.name}`, file, preview };
    });
    setFiles((current) => [...current, ...selected]);
    setScanCards([]);
  };

  const handleInput = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.currentTarget.files) addFiles(event.currentTarget.files);
    event.currentTarget.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    addFiles(event.dataTransfer.files);
  };

  const removeFile = (selected: SelectedFile) => {
    if (selected.preview) {
      URL.revokeObjectURL(selected.preview);
      previewUrls.current = previewUrls.current.filter((url) => url !== selected.preview);
    }
    setFiles((current) => current.filter((file) => file.id !== selected.id));
  };

  const clearFiles = () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrls.current = [];
    setFiles([]);
    setScanCards([]);
  };

  const close = (nextOpen: boolean) => {
    if (!nextOpen && scanning) return;
    if (!nextOpen) {
      clearFiles();
      setType("Delivery note");
    }
    onOpenChange(nextOpen);
  };

  const storeAndReview = (drafts: UploadReviewDraft[]) => {
    setLastSupplierId(supplierId);
    setReviewDrafts(drafts);
    clearFiles();
    onOpenChange(false);
    router.push("/inbox/review");
  };

  const wait = (milliseconds: number) => new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

  const scanDocuments = async () => {
    if (!files.length || scanning) return;
    const drafts = files.map((selected, index) => createReviewDraft({
      filename: selected.file.name,
      supplierId,
      siteId: targetSite,
      type,
      products: data.products,
      suppliers,
      sequence: index,
    }));
    setScanCards(files.map((selected) => ({ id: selected.id, name: selected.file.name, status: "Uploaded", progress: 0 })));
    setScanning(true);
    for (const selected of files) {
      setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Scanning", progress: 4 } : card));
      for (let progress = 20; progress <= 100; progress += 20) {
        await wait(300);
        setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, progress } : card));
      }
      setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Extracted" } : card));
      await wait(100);
    }
    setScanning(false);
    storeAndReview(drafts);
  };

  const enterManually = () => {
    const draft = createReviewDraft({
      filename: "Manual entry",
      supplierId,
      siteId: targetSite,
      type,
      products: data.products,
      suppliers,
      manual: true,
    });
    storeAndReview([draft]);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto p-0">
        <DialogHeader className="border-b border-border bg-card px-5 py-5 sm:px-7">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent text-primary"><ScanLine size={19} /></span>
            <div className="min-w-0"><DialogTitle className="font-heading text-2xl">Add supplier paperwork</DialogTitle><DialogDescription className="mt-1 max-w-[58ch] text-xs leading-5">Choose the pub and supplier, then add delivery notes, credits or invoices for review.</DialogDescription></div>
          </div>
        </DialogHeader>

        <div className="space-y-5 px-5 py-5 sm:px-7">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5"><Label htmlFor="upload-supplier">Supplier</Label><Select value={supplierId} onValueChange={(value) => setSupplierId(value ?? lastSupplierId)}><SelectTrigger id="upload-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label htmlFor="upload-site">Pub site</Label><Select value={targetSite} onValueChange={(value) => setTargetSite(value ?? targetSite)}><SelectTrigger id="upload-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{selectableSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><div className="flex items-center gap-1.5"><Label htmlFor="upload-type">Document type</Label>{isSupervisor && <Tooltip><TooltipTrigger render={<button type="button" aria-label="Why other document types are unavailable" className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted"><Info size={12} /></button>} /><TooltipContent>Bar Supervisors can upload delivery notes only.</TooltipContent></Tooltip>}</div><Select value={type} onValueChange={(value) => { if (value && documentTypes.includes(value as DocumentType)) setType(value as DocumentType); }}><SelectTrigger id="upload-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{documentTypes.map((item) => <SelectItem key={item} value={item} disabled={isSupervisor && item !== "Delivery note"} title={isSupervisor && item !== "Delivery note" ? "Bar Supervisors can upload delivery notes only." : undefined}>{item}{isSupervisor && item !== "Delivery note" ? " · role restricted" : ""}</SelectItem>)}</SelectContent></Select>{isSupervisor && <p className="text-[10px] text-muted-foreground">Bar Supervisors can upload delivery notes only.</p>}</div>
          </div>

          <div onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }} onDrop={handleDrop} className={`rounded-md border-2 border-dashed px-4 py-7 text-center transition-colors sm:px-7 ${dragOver ? "border-primary bg-accent/50" : "border-border bg-background"}`}>
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><UploadCloud size={22} /></span>
            <h2 className="mt-3 text-sm font-semibold">Drop paperwork here</h2>
            <p className="mt-1 text-xs text-muted-foreground">PDFs and images are accepted. Add multiple files together.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => fileInput.current?.click()} disabled={scanning}><ImagePlus size={14} /> Choose files</Button>
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => cameraInput.current?.click()} disabled={scanning}><Camera size={14} /> Take photo</Button>
            </div>
            <input ref={fileInput} type="file" accept="image/*,application/pdf" multiple className="sr-only" onChange={handleInput} aria-label="Choose documents" />
            <input ref={cameraInput} type="file" accept="image/*,application/pdf" capture="environment" multiple className="sr-only" onChange={handleInput} aria-label="Take a photo of a document" />
          </div>

          {files.length > 0 && <section aria-label="Selected files" className="space-y-2">
            <div className="flex items-center justify-between gap-3"><h3 className="text-xs font-semibold">Selected files <span className="text-muted-foreground">({files.length})</span></h3>{!scanning && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={clearFiles}>Clear all</Button>}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(scanCards.length ? scanCards : files.map((selected) => ({ id: selected.id, name: selected.file.name, status: "Uploaded" as const, progress: 0 }))).map((card) => {
                const selected = files.find((file) => file.id === card.id);
                return <article key={card.id} className="flex min-w-0 items-center gap-3 rounded-sm border border-border bg-card px-3 py-2.5">
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted text-primary">{selected?.preview ? <Image src={selected.preview} alt="" width={40} height={40} unoptimized className="size-full object-cover" /> : <FileText size={18} />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold" title={card.name}>{card.name}</span><span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-0.5 font-semibold text-accent-foreground"><Info size={10} /> Demo extraction</span><span>{card.status}</span></span>{card.status === "Scanning" && <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${card.progress}%` }} /></span>}</span>
                  {card.status === "Extracted" ? <Check size={15} className="shrink-0 text-success" /> : !scanning && selected ? <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${card.name}`} onClick={() => removeFile(selected)}><Trash2 size={14} /></Button> : card.status === "Scanning" ? <LoaderCircle size={15} className="shrink-0 animate-spin text-primary" /> : null}
                </article>;
              })}
            </div>
          </section>}

          <div className="flex items-start gap-2 rounded-sm border border-warning/25 bg-warning/5 px-3 py-2.5 text-[11px] leading-5 text-warning"><Info size={14} className="mt-0.5 shrink-0" /><p>Demo extraction uses sample fields and products. Your selected paperwork is not actually read, and no document AI is connected.</p></div>
          {!canUpload && <div className="rounded-sm border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Your current role can review paperwork but can’t upload documents.</div>}
        </div>

        <DialogFooter className="flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <Button type="button" variant="link" className="h-auto justify-start px-0 text-xs" onClick={enterManually} disabled={scanning || !canUpload}><FilePlus2 size={14} className="mr-1.5" /> Enter manually</Button>
          <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" onClick={() => close(false)} disabled={scanning}>Cancel</Button><Button type="button" onClick={scanDocuments} disabled={!files.length || scanning || !canUpload} className="gap-2">{scanning ? <><LoaderCircle size={15} className="animate-spin" /> Scanning documents</> : <><ScanLine size={15} /> Scan documents</>}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
