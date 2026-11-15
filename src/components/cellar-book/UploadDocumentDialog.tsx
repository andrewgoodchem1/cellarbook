"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Camera, Check, FilePlus2, FileText, ImagePlus, Info, LoaderCircle, ScanLine, Trash2, UploadCloud } from "lucide-react";
import { jsPDF } from "jspdf";
import { scanSupplierDocument } from "@/app/actions";
import { startCellarPhotoUpload } from "@/app/cellar-actions";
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
  status: "Uploaded" | "Scanning" | "Extracted" | "Failed";
  progress: number;
  error?: string;
}

interface UploadDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const documentTypes: DocumentType[] = ["Delivery note", "Credit note", "Invoice"];
const maxDocumentBytes = 8 * 1024 * 1024;
const supportedImageTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const supportedDocumentTypes = new Set([...supportedImageTypes, "application/pdf"]);
const inferredDocumentTypes: Record<string, string> = {
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
  webp: "image/webp",
};

function documentMimeType(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return inferredDocumentTypes[extension] ?? "";
}

async function prepareDocumentFile(file: File): Promise<File> {
  const contentType = documentMimeType(file);
  if (supportedDocumentTypes.has(contentType)) {
    return file.type === contentType ? file : new File([file], file.name, { type: contentType });
  }
  if (!contentType.startsWith("image/")) return file;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("This photo format isn’t supported by your browser.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!jpeg) throw new Error("This photo couldn’t be prepared for reading.");
  const name = file.name.replace(/\.[^.]+$/, "") || "supplier-document";
  return new File([jpeg], `${name}.jpg`, { type: "image/jpeg" });
}

export default function UploadDocumentDialog({ open, onOpenChange }: UploadDocumentDialogProps) {
  const router = useRouter();
  const { groupId, data, role, siteId, reviewDrafts, lastSupplierId, setLastSupplierId, setReviewDrafts, canDo, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const suppliers = data.suppliers.filter((supplier) => !supplier.archived);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [scanCards, setScanCards] = useState<ScanCard[]>([]);
  const [extractedDrafts, setExtractedDrafts] = useState<Record<string, UploadReviewDraft>>({});
  const [supplierId, setSupplierId] = useState(lastSupplierId);
  const [targetSite, setTargetSite] = useState(siteId === "group" ? "" : siteId);
  const [type, setType] = useState<DocumentType>("Delivery note");
  const [dragOver, setDragOver] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [combinePages, setCombinePages] = useState(false);
  const previewUrls = useRef<string[]>([]);
  const preparedFiles = useRef(new Map<string, File>());
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const canUpload = canDo("upload-any") || canDo("upload-delivery");
  const canUploadAny = canDo("upload-any");
  const canUploadDelivery = canDo("upload-delivery");
  const allowedDocumentTypes = documentTypes.filter((item) => canUploadAny || (item === "Delivery note" && canUploadDelivery));
  const isSupervisor = role === "Bar Supervisor";
  const selectableSites = sites.filter((site) => allowedSiteIds.includes(site.id));
  const scanStarted = scanCards.length > 0;
  const visibleScanCards: ScanCard[] = scanCards.length
    ? scanCards
    : files.map((selected) => ({ id: selected.id, name: selected.file.name, status: "Uploaded", progress: 0 }));

  useEffect(() => {
    if (!open) return;
    setSupplierId(lastSupplierId);
    setTargetSite(allowedSiteIds.includes(siteId) ? siteId : selectableSites[0]?.id ?? "");
    setType("Delivery note");
  }, [open, lastSupplierId, siteId, role]);

  useEffect(() => () => previewUrls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const addFiles = (incoming: FileList | File[]) => {
    const nextFiles = Array.from(incoming);
    if (!nextFiles.length) return;
    if (scanStarted) {
      toast.error("Finish this batch first", { description: "Retry, review, or clear the selected paperwork before adding more." });
      return;
    }
    const unsupported = nextFiles.find((file) => {
      const contentType = documentMimeType(file);
      return !contentType.startsWith("image/") && contentType !== "application/pdf";
    });
    if (unsupported) {
      toast.error("Choose an image or PDF", { description: `${unsupported.name} isn’t a supported document type.` });
      return;
    }
    const oversized = nextFiles.find((file) => file.size > maxDocumentBytes);
    if (oversized) {
      toast.error("This file is too large", { description: `${oversized.name} is over 8 MB. Choose a smaller photo or PDF.` });
      return;
    }
    const selected = nextFiles.map((file, index): SelectedFile => {
      const preview = supportedImageTypes.has(documentMimeType(file)) ? URL.createObjectURL(file) : null;
      if (preview) previewUrls.current.push(preview);
      return { id: `${Date.now()}-${index}-${file.name}`, file, preview };
    });
    setFiles((current) => [...current, ...selected]);
    setScanCards([]);
    setExtractedDrafts({});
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
    preparedFiles.current.delete(selected.id);
    setFiles((current) => current.filter((file) => file.id !== selected.id));
    setScanCards((current) => current.filter((card) => card.id !== selected.id));
    setExtractedDrafts((current) => {
      const next = { ...current };
      delete next[selected.id];
      return next;
    });
  };

  const moveFile = (id: string, direction: -1 | 1) => {
    setFiles((current) => {
      const index = current.findIndex((file) => file.id === id);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  };

  const clearFiles = () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrls.current = [];
    preparedFiles.current.clear();
    setFiles([]);
    setCombinePages(false);
    setScanCards([]);
    setExtractedDrafts({});
  };

  const close = (nextOpen: boolean) => {
    if (!nextOpen && scanning) return;
    if (!nextOpen) {
      clearFiles();
      setType("Delivery note");
    }
    onOpenChange(nextOpen);
  };

  const storeAndReview = async (drafts: UploadReviewDraft[]) => {
    try {
      const draftsWithSharedPhotos = await Promise.all(drafts.map(async (draft) => {
        const preparedDraft = { ...draft, document: { ...draft.document } };
        const photoId = draft.document.sourcePhotoId;
        const selected = photoId ? files.find((item) => item.id === photoId) : undefined;
        if (!photoId || !selected) return preparedDraft;
        const photo = preparedFiles.current.get(photoId) ?? selected.file;
        if (!supportedImageTypes.has(photo.type)) throw new Error("This photo format can’t be shared.");
        const upload = await startCellarPhotoUpload({ filename: photo.name, contentType: photo.type, size: photo.size, siteId: draft.document.siteId, documentType: draft.document.type }, groupId);
        const response = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": photo.type }, body: photo });
        if (!response.ok) throw new Error("The photo upload did not finish.");
        preparedDraft.document.sourcePhotoId = upload.publicUrl;
        return preparedDraft;
      }));
      drafts = draftsWithSharedPhotos;
    } catch {
      toast.error("The document photo couldn’t be shared", { description: "Keep this upload open and try again so your team can open the original." });
      return;
    }
    setLastSupplierId(supplierId);
    setReviewDrafts([...reviewDrafts, ...drafts.map((draft) => ({ ...draft, reviewStatus: "Unsaved" as const }))]);
    clearFiles();
    onOpenChange(false);
    router.push("/inbox/review");
  };

  const scanMultiplePages = async () => {
    if (files.length < 2 || scanning) return;
    setScanning(true);
    setScanCards(files.map((selected) => ({ id: selected.id, name: selected.file.name, status: "Scanning", progress: 10 })));
    try {
      const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
      for (let index = 0; index < files.length; index += 1) {
        const selected = files[index];
        const imageFile = await prepareDocumentFile(selected.file);
        if (!imageFile.type.startsWith("image/")) throw new Error(`${selected.file.name} is not an image page.`);
        if (index === 0) preparedFiles.current.set(selected.id, imageFile);
        const bitmap = await createImageBitmap(imageFile);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d");
        if (!context) { bitmap.close(); throw new Error("Your browser could not prepare one of the scanned pages."); }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        const imageData = canvas.toDataURL("image/jpeg", 0.88);
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        const scale = Math.min(pageWidth / canvas.width, pageHeight / canvas.height);
        const width = canvas.width * scale;
        const height = canvas.height * scale;
        if (index > 0) pdf.addPage();
        pdf.addImage(imageData, "JPEG", (pageWidth - width) / 2, (pageHeight - height) / 2, width, height, undefined, "FAST");
        setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, progress: Math.round(((index + 1) / files.length) * 65) } : card));
      }
      const blob = pdf.output("blob");
      if (blob.size > maxDocumentBytes) throw new Error("The combined PDF is over 8 MB. Use fewer pages or smaller photos.");
      const pdfFile = new File([blob], `cellarbook-${Date.now()}-${files.length}-pages.pdf`, { type: "application/pdf" });
      const formData = new FormData();
      formData.append("file", pdfFile);
      formData.append("documentType", type);
      formData.append("siteId", targetSite);
      formData.append("groupId", groupId);
      const result = await scanSupplierDocument(formData);
      if ("error" in result) throw new Error(result.error);
      const draft = createReviewDraft({
        filename: `Multi-page scan (${files.length} pages).pdf`,
        supplierId,
        siteId: targetSite,
        type,
        products: data.products.filter((product) => !product.archived),
        suppliers,
        sequence: 0,
        extraction: result.extraction,
      });
      draft.document.sourcePhotoId = files[0].id;
      setScanCards((current) => current.map((card) => ({ ...card, status: "Extracted", progress: 100, error: undefined })));
      await storeAndReview([draft]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "The pages could not be combined. Try again or upload them separately.";
      setScanCards((current) => current.map((card) => ({ ...card, status: "Failed", progress: 0, error: message })));
      toast.error("The multi-page scan could not be completed", { description: message });
    } finally {
      setScanning(false);
    }
  };

  const scanDocuments = async () => {
    if (combinePages) {
      await scanMultiplePages();
      return;
    }
    if (!files.length || scanning) return;
    const pendingFiles = files.filter((selected) => !extractedDrafts[selected.id]);
    if (!pendingFiles.length) {
      storeAndReview(files.flatMap((selected) => extractedDrafts[selected.id] ? [extractedDrafts[selected.id]] : []));
      return;
    }
    if (!scanStarted) {
      setScanCards(files.map((selected) => ({ id: selected.id, name: selected.file.name, status: "Uploaded", progress: 0 })));
    }
    setScanning(true);
    const completedDrafts = files.flatMap((selected) => extractedDrafts[selected.id] ? [extractedDrafts[selected.id]] : []);
    const completedIds = new Set(files.filter((selected) => extractedDrafts[selected.id]).map((selected) => selected.id));
    for (const selected of pendingFiles) {
      setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Scanning", progress: 10, error: undefined } : card));
      try {
        const readableFile = await prepareDocumentFile(selected.file);
        preparedFiles.current.set(selected.id, readableFile);
        const formData = new FormData();
        formData.append("file", readableFile);
        formData.append("documentType", type);
        formData.append("siteId", targetSite);
        formData.append("groupId", groupId);
        const result = await scanSupplierDocument(formData);
        if ("error" in result) {
          setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Failed", progress: 0, error: result.error } : card));
          continue;
        }
        const draft = createReviewDraft({
          filename: selected.file.name,
          supplierId,
          siteId: targetSite,
          type,
          products: data.products.filter((product) => !product.archived),
          suppliers,
          sequence: files.indexOf(selected),
          extraction: result.extraction,
        });
        if (readableFile.type.startsWith("image/")) draft.document.sourcePhotoId = selected.id;
        completedDrafts.push(draft);
        completedIds.add(selected.id);
        setExtractedDrafts((current) => ({ ...current, [selected.id]: draft }));
        setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Extracted", progress: 100 } : card));
      } catch {
        setScanCards((current) => current.map((card) => card.id === selected.id ? { ...card, status: "Failed", progress: 0, error: "This document couldn’t be read. Try again or enter it manually." } : card));
      }
    }
    setScanning(false);
    const hasFailures = files.some((selected) => !completedIds.has(selected.id));
    if (!hasFailures) storeAndReview(completedDrafts);
    else toast.error("Some paperwork still needs attention", { description: "Retry the failed scan or review the documents that were read." });
  };

  const reviewExtracted = () => {
    const drafts = files.flatMap((selected) => extractedDrafts[selected.id] ? [extractedDrafts[selected.id]] : []);
    if (drafts.length) storeAndReview(drafts);
  };

  const enterManually = () => {
    const draft = createReviewDraft({
      filename: "Manual entry",
      supplierId,
      siteId: targetSite,
      type,
      products: data.products.filter((product) => !product.archived),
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
            <div className="space-y-1.5"><Label htmlFor="upload-supplier">Supplier</Label><Select value={supplierId} onValueChange={(value) => setSupplierId(value ?? lastSupplierId)} disabled={scanStarted}><SelectTrigger id="upload-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><Label htmlFor="upload-site">Pub site</Label><Select value={targetSite} onValueChange={(value) => setTargetSite(value ?? targetSite)} disabled={scanStarted}><SelectTrigger id="upload-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{selectableSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1.5"><div className="flex items-center gap-1.5"><Label htmlFor="upload-type">Document type</Label>{!canUploadAny && canUploadDelivery && <Tooltip><TooltipTrigger render={<button type="button" aria-label="Why other document types are unavailable" className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted"><Info size={12} /></button>} /><TooltipContent>This role can upload delivery notes only.</TooltipContent></Tooltip>}</div><Select value={type} onValueChange={(value) => { if (value && allowedDocumentTypes.includes(value as DocumentType)) setType(value as DocumentType); }} disabled={scanStarted}><SelectTrigger id="upload-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{documentTypes.map((item) => <SelectItem key={item} value={item} disabled={!allowedDocumentTypes.includes(item)} title={!allowedDocumentTypes.includes(item) ? "This document type isn’t available for the selected role." : undefined}>{item}{!allowedDocumentTypes.includes(item) ? " · role restricted" : ""}</SelectItem>)}</SelectContent></Select>{!canUploadAny && canUploadDelivery && <p className="text-[10px] text-muted-foreground">This role can upload delivery notes only.</p>}</div>
          </div>

          <div onDragOver={(event) => { event.preventDefault(); setDragOver(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }} onDrop={handleDrop} className={`rounded-md border-2 border-dashed px-4 py-7 text-center transition-colors sm:px-7 ${dragOver ? "border-primary bg-accent/50" : "border-border bg-background"}`}>
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><UploadCloud size={22} /></span>
            <h2 className="mt-3 text-sm font-semibold">Drop paperwork here</h2>
            <p className="mt-1 text-xs text-muted-foreground">PDFs and images are accepted. Add multiple files together.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => fileInput.current?.click()} disabled={scanStarted}><ImagePlus size={14} /> Choose files</Button>
              <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => cameraInput.current?.click()} disabled={scanStarted}><Camera size={14} /> Take photo</Button>
            </div>
            <input ref={fileInput} type="file" accept="image/*,application/pdf" multiple className="sr-only" onChange={handleInput} aria-label="Choose documents" disabled={scanStarted} />
            <input ref={cameraInput} type="file" accept="image/*,application/pdf" capture="environment" multiple className="sr-only" onChange={handleInput} aria-label="Take a photo of a document" disabled={scanStarted} />
          </div>

          {files.length > 0 && <section aria-label="Selected files" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xs font-semibold">Selected pages / files <span className="text-muted-foreground">({formatQuantity(files.length)})</span></h3>{!scanning && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={clearFiles}>Clear all</Button>}</div>
            {files.length > 1 && files.every((selected) => documentMimeType(selected.file).startsWith("image/")) && <label className="flex cursor-pointer items-start gap-2 rounded-sm border border-primary/20 bg-accent/25 px-3 py-2.5 text-xs"><input type="checkbox" className="mt-0.5 accent-primary" checked={combinePages} onChange={(event) => setCombinePages(event.target.checked)} disabled={scanning || scanStarted} /><span><span className="block font-semibold">Combine photos into one multi-page PDF</span><span className="mt-0.5 block text-muted-foreground">Keep these pages together as one supplier document, in the order shown below.</span></span></label>}
            <div className="grid gap-2 sm:grid-cols-2">
              {visibleScanCards.map((card) => {
                const selected = files.find((file) => file.id === card.id);
                return <article key={card.id} className="flex min-w-0 items-center gap-3 rounded-sm border border-border bg-card px-3 py-2.5">
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted text-primary">{selected?.preview ? <Image src={selected.preview} alt="" width={40} height={40} unoptimized className="size-full object-cover" /> : <FileText size={18} />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold" title={card.name}>{card.name}</span><span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="inline-flex items-center gap-1 rounded-full bg-accent px-1.5 py-0.5 font-semibold text-accent-foreground"><ScanLine size={10} /> Paperwork scan</span><span>{card.status === "Failed" ? "Needs retry" : card.status}</span></span>{card.status === "Scanning" && <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${card.progress}%` }} /></span>}{card.error && <span className="mt-1 block text-[10px] leading-4 text-destructive">{card.error}</span>}</span>
                  {!scanning && selected && <div className="flex shrink-0 items-center gap-0.5">{!scanStarted && <><Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${card.name} up`} disabled={files[0]?.id === selected.id} onClick={() => moveFile(selected.id, -1)}><ArrowUp size={13} /></Button><Button type="button" variant="ghost" size="icon-xs" aria-label={`Move ${card.name} down`} disabled={files[files.length - 1]?.id === selected.id} onClick={() => moveFile(selected.id, 1)}><ArrowDown size={13} /></Button></>}<Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${card.name}`} onClick={() => removeFile(selected)}><Trash2 size={14} /></Button></div>}
                  {card.status === "Extracted" && <Check size={15} className="shrink-0 text-success" />}{card.status === "Scanning" && <LoaderCircle size={15} className="shrink-0 animate-spin text-primary" />}
                </article>;
              })}
            </div>
          </section>}

          <div className="flex items-start gap-2 rounded-sm border border-info/25 bg-info/5 px-3 py-2.5 text-[11px] leading-5 text-info"><Info size={14} className="mt-0.5 shrink-0" /><p>We’ll read the paperwork into an editable draft. Check every field before approval; only matched product lines change stock.</p></div>
          {!canUpload && <div className="rounded-sm border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">Your current role can review paperwork but can’t upload documents.</div>}
        </div>

        <DialogFooter className="flex-col-reverse gap-2 border-t border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <Button type="button" variant="link" className="h-auto justify-start px-0 text-xs" onClick={enterManually} disabled={scanStarted || !canUpload}><FilePlus2 size={14} className="mr-1.5" /> Enter manually</Button>
          <div className="flex flex-wrap justify-end gap-2">{scanStarted && Object.keys(extractedDrafts).length > 0 && !scanning && <Button type="button" variant="outline" onClick={reviewExtracted}>Review extracted</Button>}<Button type="button" variant="outline" onClick={() => close(false)} disabled={scanning}>Cancel</Button><Button type="button" onClick={scanDocuments} disabled={!files.some((selected) => !extractedDrafts[selected.id]) || scanning || !canUpload} className="gap-2">{scanning ? <><LoaderCircle size={15} className="animate-spin" /> {combinePages ? "Combining and reading pages" : "Reading paperwork"}</> : <><ScanLine size={15} /> {combinePages ? "Combine & scan as one PDF" : scanCards.some((card) => card.status === "Failed") ? "Retry failed scans" : "Scan documents"}</>}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
