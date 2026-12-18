"use client";

import { individualTransferQuantity, transferCaseSize, transferDisplay } from "@/lib/cellar-transfer-units";
import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useState } from "react";
import { ArrowRightLeft, Check, Download, Plus, Trash2 } from "lucide-react";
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

import { dispatchCellarTransferBatch, listTransferDestinations } from "@/app/cellar-transfer-actions";

const transferLocations = ["Pub stock", "Hop Pole Kitchen", "Old Restoration Kitchen"];

interface SiteTransferDialogProps {
  sites: Site[];
  products: Product[];
  defaultFromSiteId: string;
  onClose: () => void;
}

export default function SiteTransferDialog({ sites, products, defaultFromSiteId, onClose }: SiteTransferDialogProps) {
  const { groupId, saveStatus, refreshWorkspace } = useCellarBook();
  const [fromSiteId, setFromSiteId] = useState(defaultFromSiteId);
  const [toSiteId, setToSiteId] = useState(sites.find((site) => site.id !== defaultFromSiteId)?.id ?? defaultFromSiteId);
  const [fromLocation, setFromLocation] = useState("Pub stock");
  const [toLocation, setToLocation] = useState("Pub stock");
  const [items, setItems] = useState(() => [{ requestId: crypto.randomUUID(), productId: "", quantityMode: "individual", quantity: "" }]);
  const updateItem = (index: number, patch: Partial<(typeof items)[number]>) => setItems((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [savedTransfers, setSavedTransfers] = useState<StockTransfer[]>([]);
  const savedTransfer = savedTransfers[0];
  const [destinations, setDestinations] = useState<Array<{ id: string; name: string; town?: string }>>(sites);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void listTransferDestinations(groupId).then((rows) => { if (active) setDestinations(rows); }).catch(() => { if (active) setError("Couldn’t load receiving pubs. Close and reopen to retry."); });
    return () => { active = false; };
  }, [groupId]);
  const lines = items.map((item) => {
    const product = products.find((product) => product.id === item.productId);
    const caseSize = product ? transferCaseSize(product) : null;
    const individual = Boolean(caseSize && item.quantityMode === "individual");
    const enteredAmount = Number(item.quantity);
    const amount = individual && product ? individualTransferQuantity(product, enteredAmount) ?? NaN : enteredAmount;
    return { ...item, product, caseSize, individual, enteredAmount, amount };
  });
  const internalMove = fromSiteId === toSiteId;
  const canSubmit = Boolean(fromSiteId && toSiteId && (!internalMove || fromLocation !== toLocation) && date
    && lines.every((line) => line.product && Number.isFinite(line.amount) && line.amount > 0)
    && new Set(items.map((item) => item.productId)).size === items.length);

  const downloadSheet = () => {
    const transfer = savedTransfers[0];
    const transferProduct = products.find((item) => item.id === transfer.productId);
    downloadStockTransferSheet({
      items: savedTransfers.map((row) => {
        const item = products.find((product) => product.id === row.productId);
        return { product: item ? productLabel(item) : "Removed product", pack: item?.pack ?? "", ...transferDisplay(row) };
      }),
      recordOnly: transfer.recordOnly,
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
    if (!canSubmit || busy) return;
    if (saveStatus !== "saved") { setError("Wait for your current edits to save before recording transfers."); return; }
    setBusy(true); setError("");
    try {
      const saved = await dispatchCellarTransferBatch({ fromSiteId, fromLocation, toSiteId, toLocation, date, notes,
        items: lines.map((line) => ({ requestId: line.requestId, productId: line.productId, quantity: line.amount, ...(line.individual ? { itemQuantity: line.enteredAmount } : {}) })),
      }, groupId);
      setSavedTransfers(saved);
      try { await refreshWorkspace(); }
      catch { setError("Your transfer was saved, but the workspace couldn’t refresh. Refresh the page to see the latest records; don’t record it again."); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Transfer could not be confirmed. Retry unchanged to avoid duplicates."); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
        {!savedTransfer && <p className="text-xs text-muted-foreground">Record only: stock levels are not adjusted at dispatch, acceptance or rejection. Save current edits before recording.</p>}
        {savedTransfer ? <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading text-2xl"><Check size={20} className="text-primary" /> {savedTransfer.status === "Pending" ? "Awaiting acceptance" : "Transfer recorded"}</DialogTitle>
            <DialogDescription>{savedTransfer.status === "Pending" ? "Transfer items recorded for acceptance. The receiving pub accepts each item separately. Neither pub’s stock balance is adjusted." : "Your transfer items are saved without adjusting stock. Download a sheet to print or keep as a PDF."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 rounded-md border border-border bg-muted/25 p-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><p className="text-xs text-muted-foreground">From</p><p className="mt-1 font-semibold">{sites.find((site) => site.id === savedTransfer.fromSiteId)?.name} · {savedTransfer.fromLocation}</p></div>
              <div><p className="text-xs text-muted-foreground">To</p><p className="mt-1 font-semibold">{destinations.find((site) => site.id === savedTransfer.toSiteId)?.name} · {savedTransfer.toLocation}</p></div>
            </div>
            <p className="text-xs text-muted-foreground">{savedTransfer.date} · {savedTransfers.length} item{savedTransfers.length === 1 ? "" : "s"}</p>
            <ul className="divide-y divide-border">{savedTransfers.map((row) => {
              const product = products.find((item) => item.id === row.productId);
              return <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2"><span className="font-semibold">{product ? productLabel(product) : "Removed product"}</span><span className="tabular-nums">{formatQuantity(transferDisplay(row).quantity)} {transferDisplay(row).unit}</span></li>;
            })}</ul>
            {savedTransfer.notes && <p className="border-t border-border pt-3 text-xs leading-5 text-muted-foreground">{savedTransfer.notes}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={onClose}>Done</Button>
            <Button className="gap-2" onClick={downloadSheet}><Download size={15} /> Download transfer sheet</Button>
          </DialogFooter>
        </> : <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-2xl"><ArrowRightLeft size={20} className="text-primary" /> Record transfer</DialogTitle>
          <DialogDescription>Add several items to one transfer between pubs or a kitchen handover. Stock levels stay unchanged, even when stock shows zero.</DialogDescription>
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
          <div className="space-y-3 sm:col-span-2">
            <p className="text-sm font-semibold">Stock items ({items.length}/50)</p>
            {lines.map((line, index) => {
              const { product, caseSize, individual } = line;
              const choices = products.filter((product) => product.id === line.productId || !items.some((item) => item.productId === product.id));
              const productId = index === 0 ? "transfer-product" : `transfer-product-${index}`;
              const quantityId = index === 0 ? "transfer-quantity" : `transfer-quantity-${index}`;
              const unitId = index === 0 ? "transfer-unit" : `transfer-unit-${index}`;
              return <div key={line.requestId} className="space-y-3 rounded-md border border-border p-3">
                <div className="flex items-center justify-between gap-2"><Label htmlFor={productId}>Item {index + 1}</Label><Button type="button" variant="ghost" size="sm" disabled={items.length === 1} aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} /> Remove</Button></div>
                <Select value={line.productId || "choose-product"} items={{ "choose-product": "Choose a product", ...getProductCategorySelectItems(choices, (item) => `${productLabel(item)} · ${item.pack}`) }} onValueChange={(value) => { if (value) updateItem(index, { productId: value === "choose-product" ? "" : value, quantity: "", quantityMode: "individual" }); }}>
                  <SelectTrigger id={productId} className="w-full min-w-0"><SelectValue placeholder="Choose a product" /></SelectTrigger>
                  <SelectContent><SelectItem value="choose-product">Choose a product</SelectItem><ProductCategorySelectOptions products={choices} formatOption={(item) => `${productLabel(item)} · ${item.pack}`} /></SelectContent>
                </Select>
                {caseSize && <div className="space-y-1.5"><Label htmlFor={unitId}>Transfer quantity unit · item {index + 1}</Label><Select value={line.quantityMode} onValueChange={(value) => { if (value) updateItem(index, { quantityMode: value, quantity: "" }); }}><SelectTrigger id={unitId} className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="individual">Individual cans / bottles</SelectItem><SelectItem value="stock">Cases of {caseSize}</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">{caseSize} containers per case.</p></div>}
                <div className="space-y-1.5"><Label htmlFor={quantityId}>Quantity · item {index + 1} {product ? `(${individual ? "individual cans/bottles" : productUnitLabel(product)})` : ""}</Label><Input id={quantityId} type="number" min={individual ? "1" : "0.01"} step={individual ? "1" : "any"} value={line.quantity} onChange={(event) => updateItem(index, { quantity: event.target.value })} placeholder="e.g. 2" /></div>
              </div>;
            })}
            <Button type="button" variant="outline" className="gap-2" disabled={items.length >= 50 || items.length >= products.length} onClick={() => setItems((current) => [...current, { requestId: crypto.randomUUID(), productId: "", quantityMode: "individual", quantity: "" }])}><Plus size={15} /> Add another item</Button>
            <p className="text-xs text-muted-foreground">Save all items together. Between pubs, each item is accepted separately by the receiving pub.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-date">Transfer date</Label>
            <Input id="transfer-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <div className="rounded-md border border-border bg-muted/35 p-3 text-xs sm:col-span-2"><p className="font-semibold">Record only · no stock adjustment</p><p className="mt-1 leading-5 text-muted-foreground">Any positive quantity can be recorded regardless of stock shown. Neither pub’s balance will change.</p></div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="transfer-notes">Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="transfer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add a reason or handover detail" rows={2} />
          </div>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button onClick={() => void saveTransfer()} disabled={!canSubmit || busy || saveStatus !== "saved"}>{busy ? "Saving…" : internalMove ? "Record handover" : "Dispatch for acceptance"}</Button>
        </DialogFooter>
        </>}
        {error && <p role="alert" className="sticky bottom-0 rounded-md border border-destructive bg-background p-3 text-sm text-destructive">{error} {!savedTransfer && "Your entries are still here. Retry without changing them if the result is uncertain."}</p>}
      </DialogContent>
    </Dialog>
  );
}
