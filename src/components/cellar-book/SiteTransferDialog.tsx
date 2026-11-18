"use client";

import { individualTransferQuantity, transferCaseSize, transferDisplay } from "@/lib/cellar-transfer-units";
import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useState } from "react";
import { ArrowRightLeft, Check, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ProductCategorySelectOptions, { getProductCategorySelectItems } from "@/components/cellar-book/ProductCategorySelectOptions";
import { Textarea } from "@/components/ui/textarea";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, productUnitLabel, type Product, type Site, type StockTransfer } from "@/lib/cellar-data";
import { downloadStockTransferSheet } from "@/lib/cellar-transfer-sheet";
import { toast } from "sonner";

import { dispatchCellarTransfer, listTransferDestinations } from "@/app/cellar-transfer-actions";

const transferLocations = ["Pub stock", "Hop Pole Kitchen", "Old Restoration Kitchen"];

interface SiteTransferDialogProps {
  sites: Site[];
  products: Product[];
  defaultFromSiteId: string;
  onClose: () => void;
}

export default function SiteTransferDialog({ sites, products, defaultFromSiteId, onClose }: SiteTransferDialogProps) {
  const { addStockTransfer, groupId, saveStatus, refreshWorkspace } = useCellarBook();
  const [fromSiteId, setFromSiteId] = useState(defaultFromSiteId);
  const [toSiteId, setToSiteId] = useState(sites.find((site) => site.id !== defaultFromSiteId)?.id ?? defaultFromSiteId);
  const [fromLocation, setFromLocation] = useState("Pub stock");
  const [toLocation, setToLocation] = useState("Pub stock");
  const [productId, setProductId] = useState("");
  const [quantityMode, setQuantityMode] = useState("individual");
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [savedTransfer, setSavedTransfer] = useState<StockTransfer | null>(null);
  const [destinations, setDestinations] = useState<Array<{ id: string; name: string; town?: string }>>(sites);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    let active = true;
    void listTransferDestinations(groupId).then((rows) => { if (active) setDestinations(rows); }).catch(() => { if (active) setError("Couldn’t load receiving pubs. Close and reopen to retry."); });
    return () => { active = false; };
  }, [groupId]);
  const product = products.find((item) => item.id === productId);
  const available = product?.stock[fromSiteId] ?? 0;
  const caseSize = product ? transferCaseSize(product) : null;
  const individual = Boolean(caseSize && quantityMode === "individual");
  const enteredAmount = Number(quantity);
  const amount = individual && product ? individualTransferQuantity(product, enteredAmount) ?? NaN : enteredAmount;
  const displayUnit = individual ? "individual cans/bottles" : product ? productUnitLabel(product) : "";
  const availableEntry = individual ? Math.floor((available * caseSize!) + 1e-8) : available;
  const internalMove = fromSiteId === toSiteId;
  const canSubmit = Boolean(product && fromSiteId && toSiteId && (!internalMove || fromLocation !== toLocation) && date && Number.isFinite(amount) && amount > 0 && amount <= available + 1e-9);

  const downloadSheet = (transfer: StockTransfer) => {
    const transferProduct = products.find((item) => item.id === transfer.productId);
    downloadStockTransferSheet({
      reference: transfer.id,
      date: transfer.date,
      fromSite: sites.find((site) => site.id === transfer.fromSiteId)?.name ?? "Unknown pub",
      fromLocation: transfer.fromLocation ?? "Pub stock",
      toSite: destinations.find((site) => site.id === transfer.toSiteId)?.name ?? transfer.toSiteName ?? "Unknown pub",
      toLocation: transfer.toLocation ?? "Pub stock",
      product: transferProduct ? productLabel(transferProduct) : "Removed product",
      pack: transferProduct?.pack ?? "",
      quantity: transferDisplay(transfer).quantity,
      unit: transferDisplay(transfer).unit,
      transferredBy: transfer.transferredBy,
      notes: `${transfer.status === "Pending" ? "Awaiting receiving-site acceptance. " : ""}${transfer.notes}`,
    });
  };

  const saveTransfer = async () => {
    if (!product || !canSubmit || busy) return;
    if (!internalMove && saveStatus !== "saved") { setError("Wait for your current edits to save before dispatching stock."); return; }
    setBusy(true); setError("");
    if (!internalMove) {
      try {
        const dispatched = await dispatchCellarTransfer({ requestId, fromSiteId, fromLocation, toSiteId, toLocation, productId, quantity: amount, ...(individual ? { itemQuantity: enteredAmount } : {}), date, notes }, groupId);
        await refreshWorkspace();
        setSavedTransfer(dispatched); setBusy(false);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Dispatch could not be confirmed. Refresh before retrying."); setBusy(false); }
      return;
    }
    const saved = addStockTransfer({ fromSiteId, fromLocation, toSiteId, toLocation, productId, quantity: amount, ...(individual ? { itemQuantity: enteredAmount } : {}), date, notes });
    setBusy(false);
    if (!saved) {
      toast.error("This transfer couldn’t be saved", { description: "Check the sending pub’s available stock and try again." });
      return;
    }
    setSavedTransfer(saved);
    toast.success("Stock transfer recorded", { description: internalMove ? "The pub-wide balance stays the same for an internal move." : `${enteredAmount} ${displayUnit} moved between pub stock balances.` });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!internalMove && <p className="text-xs text-muted-foreground">The sending pub’s stock is deducted at dispatch. The receiving pub must accept before it is added to their stock. Save current edits before dispatching.</p>}
        {savedTransfer ? <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-2xl"><Check size={20} className="text-primary" /> {savedTransfer.status === "Pending" ? "Awaiting acceptance" : "Transfer recorded"}</DialogTitle>
            <DialogDescription>{savedTransfer.status === "Pending" ? "Dispatched. The receiving pub must accept before stock is added there." : "Your movement is saved. Download a sheet to print or keep as a PDF."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 rounded-md border border-border bg-muted/25 p-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><p className="text-xs text-muted-foreground">From</p><p className="mt-1 font-semibold">{sites.find((site) => site.id === savedTransfer.fromSiteId)?.name} · {savedTransfer.fromLocation}</p></div>
              <div><p className="text-xs text-muted-foreground">To</p><p className="mt-1 font-semibold">{destinations.find((site) => site.id === savedTransfer.toSiteId)?.name} · {savedTransfer.toLocation}</p></div>
              <div><p className="text-xs text-muted-foreground">Stock item</p><p className="mt-1 font-semibold">{product ? productLabel(product) : "Removed product"}</p></div>
              <div><p className="text-xs text-muted-foreground">Quantity · date</p><p className="mt-1 font-semibold tabular-nums">{formatQuantity(transferDisplay(savedTransfer).quantity)} {transferDisplay(savedTransfer).unit} · {savedTransfer.date}</p></div>
            </div>
            {savedTransfer.notes && <p className="border-t border-border pt-3 text-xs leading-5 text-muted-foreground">{savedTransfer.notes}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Done</Button>
            <Button className="gap-2" onClick={() => downloadSheet(savedTransfer)}><Download size={15} /> Download transfer sheet</Button>
          </DialogFooter>
        </> : <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-2xl"><ArrowRightLeft size={20} className="text-primary" /> Transfer stock</DialogTitle>
          <DialogDescription>Move stock between pubs or record an internal handover to a kitchen area.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="transfer-from">Sending pub</Label>
            <Select value={fromSiteId} onValueChange={(value) => value && setFromSiteId(value)}>
              <SelectTrigger id="transfer-from" className="w-full"><SelectValue placeholder="Choose sending pub" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-to">Receiving pub</Label>
            <Select value={toSiteId} onValueChange={(value) => value && setToSiteId(value)}>
              <SelectTrigger id="transfer-to" className="w-full"><SelectValue placeholder="Choose receiving pub" /></SelectTrigger>
              <SelectContent>{destinations.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-from-location">Sending area</Label>
            <Select value={fromLocation} onValueChange={(value) => value && setFromLocation(value)}>
              <SelectTrigger id="transfer-from-location" className="w-full"><SelectValue placeholder="Choose sending area" /></SelectTrigger>
              <SelectContent>{transferLocations.map((location) => <SelectItem key={location} value={location}>{location}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-to-location">Receiving area</Label>
            <Select value={toLocation} onValueChange={(value) => value && setToLocation(value)}>
              <SelectTrigger id="transfer-to-location" className="w-full"><SelectValue placeholder="Choose receiving area" /></SelectTrigger>
              <SelectContent>{transferLocations.map((location) => <SelectItem key={location} value={location}>{location}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="transfer-product">Product</Label>
            <Select value={productId || "choose-product"} items={{ "choose-product": "Choose a product", ...getProductCategorySelectItems(products, (item) => `${productLabel(item)} · ${item.pack}`) }} onValueChange={(value) => { if (value) { setProductId(value === "choose-product" ? "" : value); setQuantity(""); setQuantityMode("individual"); } }}>
              <SelectTrigger id="transfer-product" className="w-full"><SelectValue placeholder="Choose a product" /></SelectTrigger>
              <SelectContent><SelectItem value="choose-product">Choose a product</SelectItem><ProductCategorySelectOptions products={products} formatOption={(item) => `${productLabel(item)} · ${item.pack}`} /></SelectContent>
            </Select>
          </div>
          {caseSize && <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="transfer-unit">Transfer quantity unit</Label><Select value={quantityMode} onValueChange={(value) => { if (value) { setQuantityMode(value); setQuantity(""); } }}><SelectTrigger id="transfer-unit" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="individual">Individual cans / bottles</SelectItem><SelectItem value="stock">Cases of {caseSize}</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{caseSize} containers per case. Enter 1 for one can or bottle in individual mode; stock stays recorded in case equivalents.</p></div>}
          <div className="space-y-1.5">
            <Label htmlFor="transfer-quantity">Quantity {product ? `(${displayUnit})` : ""}</Label>
            <Input id="transfer-quantity" type="number" min={individual ? "1" : "0.01"} step={individual ? "1" : "any"} max={availableEntry} value={quantity} onChange={(event) => setQuantity(event.target.value)} placeholder="e.g. 2" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-date">Transfer date</Label>
            <Input id="transfer-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          {product && !internalMove && <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/35 p-3 text-xs sm:col-span-2">
            <div><p className="text-muted-foreground">Available to send</p><p className="mt-1 font-semibold tabular-nums">{formatQuantity(availableEntry)} {displayUnit}</p></div>
            <div><p className="text-muted-foreground">Receiving stock</p><p className="mt-1 font-semibold">Added only after acceptance</p></div>
          </div>}
          {product && internalMove && <div className="rounded-md border border-border bg-muted/35 p-3 text-xs sm:col-span-2"><p className="font-semibold">Internal move · {formatQuantity(availableEntry)} {displayUnit} in {sites.find((site) => site.id === fromSiteId)?.name}</p><p className="mt-1 leading-5 text-muted-foreground">The sheet records the handover between areas; the pub-wide stock total stays unchanged.</p></div>}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="transfer-notes">Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="transfer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add a reason or handover detail" rows={2} />
          </div>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button onClick={() => void saveTransfer()} disabled={!canSubmit || busy || (!internalMove && saveStatus !== "saved")}>{internalMove ? "Record handover" : "Dispatch for acceptance"}</Button>
        </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  );
}
