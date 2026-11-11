"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { productLabel, type Site, type SiteDraughtLine } from "@/lib/cellar-data";

interface DraughtSetupDialogProps {
  site: Site;
  onClose: () => void;
}

export default function DraughtSetupDialog({ site, onClose }: DraughtSetupDialogProps) {
  const { data, updateSiteDraughtLines } = useCellarBook();
  const [cleaningPints, setCleaningPints] = useState<Record<string, string>>(() => Object.fromEntries(
    (site.draughtLines ?? []).map((line) => [line.productId, String(line.cleaningPints)]),
  ));
  const draughtProducts = data.products.filter((product) => !product.archived && product.category === "Draught");

  const toggleProduct = (productId: string, checked: boolean) => {
    setCleaningPints((current) => {
      const next = { ...current };
      if (checked) next[productId] = next[productId] ?? "3";
      else delete next[productId];
      return next;
    });
  };

  const save = () => {
    const lines: SiteDraughtLine[] = Object.entries(cleaningPints).map(([productId, value]) => ({
      productId,
      cleaningPints: Number(value),
    }));
    if (lines.some((line) => !Number.isFinite(line.cleaningPints) || line.cleaningPints <= 0)) {
      toast.error("Enter a positive pint amount for each selected draught line.");
      return;
    }
    if (!updateSiteDraughtLines(site.id, lines)) {
      toast.error("You don’t have permission to change this pub’s draught range.");
      return;
    }
    toast.success(`${site.name} draught lines saved.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-2xl">Draught stock at {site.name}</DialogTitle>
          <DialogDescription>Choose the beers and ciders on tap, then set how many pints each line draws off per clean. New lines start at 3 pints; each pint is calculated as 568 ml.</DialogDescription>
        </DialogHeader>
        {draughtProducts.length ? (
          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {draughtProducts.map((product) => {
              const selected = cleaningPints[product.id] !== undefined;
              return (
                <div key={product.id} className="flex min-w-0 items-center gap-3 rounded-md border border-border px-3 py-2.5">
                  <Checkbox checked={selected} onCheckedChange={(checked) => toggleProduct(product.id, checked === true)} aria-label={`Sell ${productLabel(product)} on draught at ${site.name}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{productLabel(product)}</p>
                    <p className="truncate text-xs text-muted-foreground">{product.pack}</p>
                  </div>
                  {selected && <div className="w-24 shrink-0 space-y-1"><Label htmlFor={`clean-pints-${product.id}`} className="text-[10px]">Pints drawn off</Label><Input id={`clean-pints-${product.id}`} type="number" min="0.1" step="0.1" value={cleaningPints[product.id]} onChange={(event) => setCleaningPints((current) => ({ ...current, [product.id]: event.target.value }))} /></div>}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">Add the pub’s draught products to the catalogue first. <Link href="/products" className="font-semibold text-primary underline underline-offset-4">Open Products</Link></p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save draught setup</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
