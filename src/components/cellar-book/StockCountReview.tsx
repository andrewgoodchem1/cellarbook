"use client";

import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { countReviewKey, largeCountDifferences, uncheckedCountCells } from "@/lib/cellar-count-progress";
import { productLabel, type Product, type StockCount } from "@/lib/cellar-data";
import { formatQuantity } from "@/lib/cellar-utils";
import { pendingCountItems } from "@/lib/cellar-unlisted-count";

export default function StockCountReview({ count, products, open, onOpenChange, onComplete, onLocate }: { count: StockCount; products: Product[]; open: boolean; onOpenChange: (open: boolean) => void; onComplete: (reviewed: StockCount) => void; onLocate: (productId: string, areaId?: string) => void }) {
  const [acknowledgedReview, setAcknowledgedReview] = useState("");
  const reviewKey = countReviewKey(count);
  const acknowledged = acknowledgedReview === reviewKey;
  const unchecked = uncheckedCountCells(count);
  const differences = largeCountDifferences(count);
  const pending = pendingCountItems(count).length;
  const label = (id: string) => { const product = products.find((entry) => entry.id === id); return product ? `${productLabel(product)} · ${product.pack}` : id; };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Review before completing</DialogTitle><DialogDescription>This review covers every included product and location, not just search results. Completion replaces this pub’s ledger balances for included products only.</DialogDescription></DialogHeader>
    <p className="text-sm font-semibold">{unchecked.length} not checked · {differences.length} large differences · {pending} unlisted products awaiting setup</p>
    {!count.progress && <p className="text-sm text-warning">This older sheet has no check records. Existing quantities are kept; explicitly confirm each location before completing.</p>}
    {unchecked.length > 0 && <section><h3 className="text-sm font-semibold">Check these locations first</h3><p className="text-xs text-muted-foreground">Enter a quantity or use Confirm zero. Blank or cleared fields are not checked.</p><ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">{unchecked.map((cell) => <li key={`${cell.areaId}:${cell.productId}`}><Button variant="outline" className="h-auto w-full justify-start whitespace-normal text-left" onClick={() => onLocate(cell.productId, cell.areaId)}>{label(cell.productId)} · {cell.areaName}</Button></li>)}</ul></section>}
    <section><h3 className="text-sm font-semibold">Large differences to review</h3><p className="text-xs text-muted-foreground">Flagged at 50% or more from expected and at least 1 stock unit; any new stock of at least 1 unit when expected is zero. These are prompts to check, not a diagnosis of loss.</p>{differences.length ? <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">{differences.map((line) => <li key={line.productId} className="rounded border border-warning/40 p-2 text-xs"><p className="font-semibold">{label(line.productId)}</p><p>Expected {formatQuantity(line.expected)} → counted {formatQuantity(line.quantity)} ({formatQuantity(line.quantity - line.expected)} stock units)</p><Button size="sm" variant="ghost" onClick={() => onLocate(line.productId)}>Recheck item</Button></li>)}</ul> : <p className="mt-2 text-xs">No large differences among fully checked products.</p>}</section>
    <p className="text-xs text-muted-foreground">Removed products are not counted as zero and their balances stay unchanged. Changes after this review invalidate its confirmation. This confirmation acknowledges the differences shown above.</p>
    {differences.length > 0 && <label className="flex items-start gap-3 rounded-md border border-warning/40 p-3 text-sm"><Checkbox aria-label="I have checked and accept the large stock variances" checked={acknowledged} onCheckedChange={(checked) => setAcknowledgedReview(checked === true ? reviewKey : "")} /><span>I have checked and accept these large stock variances. Submit the quantities shown even where they differ substantially from expected stock.</span></label>}
    <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Continue counting</Button><Button disabled={unchecked.length > 0 || pending > 0 || !count.progress || (differences.length > 0 && !acknowledged)} onClick={() => { if (differences.length && !acknowledged) return; onComplete({ ...count, completionReview: reviewKey, largeVarianceAcknowledgement: differences.length ? reviewKey : undefined }); }}>Confirm reviewed count &amp; complete</Button></DialogFooter>
  </DialogContent></Dialog>;
}
