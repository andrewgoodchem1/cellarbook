"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import type { DocumentType } from "@/lib/cellar-data";
import { createReviewDraft } from "@/lib/cellar-upload";

interface UploadDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function UploadDocumentDialog(props: UploadDocumentDialogProps) {
  // Mount fresh selections whenever intake is opened, without effect-driven
  // resets overwriting the user's choices while they fill out the form.
  return props.open ? <ManualDocumentDialog {...props} /> : null;
}

function ManualDocumentDialog({ open, onOpenChange }: UploadDocumentDialogProps) {
  const router = useRouter();
  const { data, siteId, reviewDrafts, lastSupplierId, setLastSupplierId, setReviewDrafts, canDo, allowedSiteIds } = useCellarBook();
  const suppliers = data.suppliers.filter((supplier) => !supplier.archived);
  const sites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const documentTypes: DocumentType[] = canDo("upload-any") ? ["Delivery note", "Credit note", "Invoice"] : canDo("upload-delivery") ? ["Delivery note"] : [];
  const [supplierId, setSupplierId] = useState(suppliers.some((supplier) => supplier.id === lastSupplierId) ? lastSupplierId : suppliers[0]?.id ?? "");
  const [targetSite, setTargetSite] = useState(sites.some((site) => site.id === siteId) ? siteId : sites[0]?.id ?? "");
  const [type, setType] = useState<DocumentType>("Delivery note");
  const valid = documentTypes.includes(type) && suppliers.some((supplier) => supplier.id === supplierId) && sites.some((site) => site.id === targetSite);

  const enterManually = () => {
    if (!valid) return;
    const draft = createReviewDraft({ filename: "Manual entry", supplierId, siteId: targetSite, type, products: data.products.filter((product) => !product.archived), suppliers, manual: true });
    setLastSupplierId(supplierId);
    setReviewDrafts([...reviewDrafts, { ...draft, reviewStatus: "Unsaved" }]);
    onOpenChange(false);
    router.push("/inbox/review");
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle className="font-heading text-2xl">Add supplier paperwork</DialogTitle>
        <DialogDescription>Choose the pub and supplier, then enter the document details and product lines manually. Document scanning is unavailable for now.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 py-4">
        <div className="space-y-1.5"><Label htmlFor="manual-supplier">Supplier</Label><Select value={supplierId} onValueChange={(value) => setSupplierId(value ?? "")}><SelectTrigger id="manual-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="manual-site">Pub site</Label><Select value={targetSite} onValueChange={(value) => setTargetSite(value ?? "")}><SelectTrigger id="manual-site" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1.5"><Label htmlFor="manual-type">Document type</Label><Select value={type} onValueChange={(value) => { if (documentTypes.includes(value as DocumentType)) setType(value as DocumentType); }}><SelectTrigger id="manual-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{documentTypes.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
        {!documentTypes.length && <p className="text-sm text-muted-foreground">Your role cannot add paperwork.</p>}
        {!suppliers.length && <p className="text-sm text-muted-foreground">Ask a Group Admin to add a supplier first.</p>}
        {!sites.length && <p className="text-sm text-muted-foreground">A pub assignment is required before adding paperwork.</p>}
      </div>
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={enterManually} disabled={!valid} className="gap-2"><FilePlus2 size={15} /> Enter manually</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
