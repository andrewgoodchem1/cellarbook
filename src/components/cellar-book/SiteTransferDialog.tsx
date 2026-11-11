"use client";

import { useState } from "react";
import { ArrowRightLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ProductCategorySelectOptions, { getProductCategorySelectItems } from "@/components/cellar-book/ProductCategorySelectOptions";
import { Textarea } from "@/components/ui/textarea";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, productUnitLabel, type Product, type Site } from "@/lib/cellar-data";
import { toast } from "sonner";

interface SiteTransferDialogProps {
  sites: Site[];
  products: Product[];
  defaultFromSiteId: string;
  onClose: () => void;
}

export default function SiteTransferDialog({ sites, products, defaultFromSiteId, onClose }: SiteTransferDialogProps) {
  const { addStockTransfer } = useCellarBook();
  const [fromSiteId, setFromSiteId] = useState(defaultFromSiteId);
  const [toSiteId, setToSiteId] = useState(sites.find((site) => site.id !== defaultFromSiteId)?.id ?? "");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const product = products.find((item) => item.id === productId);
  const available = product?.stock[fromSiteId] ?? 0;
  const amount = Number(quantity);
  const canSubmit = Boolean(product && fromSiteId && toSiteId && fromSiteId !== toSiteId && date && Number.isFinite(amount) && amount > 0 && amount <= available);

  const changeFromSite = (nextSiteId: string) => {
    setFromSiteId(nextSiteId);
    if (nextSiteId === toSiteId) setToSiteId(sites.find((site) => site.id !== nextSiteId)?.id ?? "");
  };

  const saveTransfer = () => {
    if (!product || !canSubmit) return;
    const saved = addStockTransfer({ fromSiteId, toSiteId, productId, quantity: amount, date, notes });
    if (!saved) {
      toast.error("This transfer couldn’t be saved", { description: "Check the sending pub’s available stock and try again." });
      return;
    }
    toast.success("Stock transferred", { description: `${amount} ${productUnitLabel(product)} of ${productLabel(product)} moved from ${sites.find((site) => site.id === fromSiteId)?.name} to ${sites.find((site) => site.id === toSiteId)?.name}.` });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-heading text-2xl"><ArrowRightLeft size={20} className="text-primary" /> Transfer stock between pubs</DialogTitle>
          <DialogDescription>Choose an item and quantity. CellarBook updates both pub balances and records who moved it.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="transfer-from">Sending pub</Label>
            <Select value={fromSiteId} onValueChange={(value) => value && changeFromSite(value)}>
              <SelectTrigger id="transfer-from" className="w-full"><SelectValue placeholder="Choose sending pub" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-to">Receiving pub</Label>
            <Select value={toSiteId} onValueChange={(value) => value && setToSiteId(value)}>
              <SelectTrigger id="transfer-to" className="w-full"><SelectValue placeholder="Choose receiving pub" /></SelectTrigger>
              <SelectContent>{sites.filter((site) => site.id !== fromSiteId).map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="transfer-product">Product</Label>
            <Select value={productId || "choose-product"} items={{ "choose-product": "Choose a product", ...getProductCategorySelectItems(products, (item) => `${productLabel(item)} · ${item.pack}`) }} onValueChange={(value) => { if (value) { setProductId(value === "choose-product" ? "" : value); setQuantity(""); } }}>
              <SelectTrigger id="transfer-product" className="w-full"><SelectValue placeholder="Choose a product" /></SelectTrigger>
              <SelectContent><SelectItem value="choose-product">Choose a product</SelectItem><ProductCategorySelectOptions products={products} formatOption={(item) => `${productLabel(item)} · ${item.pack}`} /></SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-quantity">Quantity {product ? `(${productUnitLabel(product)})` : ""}</Label>
            <Input id="transfer-quantity" type="number" min="0.01" step="0.01" max={available} value={quantity} onChange={(event) => setQuantity(event.target.value)} placeholder="e.g. 2" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="transfer-date">Transfer date</Label>
            <Input id="transfer-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          {product && <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/35 p-3 text-xs sm:col-span-2">
            <div><p className="text-muted-foreground">Available to send</p><p className="mt-1 font-semibold tabular-nums">{available} {productUnitLabel(product)}</p></div>
            <div><p className="text-muted-foreground">Receiving balance after transfer</p><p className="mt-1 font-semibold tabular-nums">{(product.stock[toSiteId] ?? 0) + (Number.isFinite(amount) ? amount : 0)} {productUnitLabel(product)}</p></div>
          </div>}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="transfer-notes">Note <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="transfer-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Add a reason or handover detail" rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={saveTransfer} disabled={!canSubmit}>Transfer stock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
