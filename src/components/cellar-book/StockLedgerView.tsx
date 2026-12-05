"use client";

import LedgerRefresh from "@/components/cellar-book/LedgerRefresh";
import SupplierCostComparison from "@/components/cellar-book/SupplierCostComparison";
import { ledgerTransfers, sortLedgerProducts, transferDirection, type LedgerSort } from "@/lib/cellar-ledger-tools";
import PendingTransfersPanel from "@/components/cellar-book/PendingTransfersPanel";

import { transferDisplay, transferMovements, transferStatusLabel } from "@/lib/cellar-transfer-units";
import { productsForLedger } from "@/lib/cellar-ledger-products";
import { productSections, productCategoryLabel } from "@/lib/cellar-draught-types";
import { formatQuantity } from "@/lib/cellar-utils";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, Boxes, ChevronRight, Download, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { parForSite, productLabel, stockCategories, type Product, type StockTransfer } from "@/lib/cellar-data";
import { dateLabel, downloadCsv, money, supplierName as getSupplierName } from "@/lib/cellar-utils";
import { downloadStockTransferSheet } from "@/lib/cellar-transfer-sheet";
import CellarStatus from "@/components/cellar-book/CellarStatus";
import SiteTransferDialog from "@/components/cellar-book/SiteTransferDialog";

const categories = stockCategories;

export default function StockLedgerView() {
  const { data, siteId, canDo, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => sites.find((site) => site.id === id)?.name ?? "Unknown pub";
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedProductChoice, setSelectedProduct] = useState<Product | null | undefined>(undefined);
  const [transferOpen, setTransferOpen] = useState(false);
  const [linkedProductId, setLinkedProductId] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setLinkedProductId(new URLSearchParams(window.location.search).get("product") ?? ""), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const showPrices = canDo("view-prices");
  const activeSiteIds = siteId === "group" ? allowedSiteIds : allowedSiteIds.includes(siteId) ? [siteId] : [];
  const siteProducts = productsForLedger(data, activeSiteIds);
  const selectedProduct = siteProducts.find((product) => product.id === (selectedProductChoice === undefined ? linkedProductId : selectedProductChoice?.id)) ?? null;
  const transferSites = sites.filter((site) => allowedSiteIds.includes(site.id));
  const filteredProducts = siteProducts.filter((product) => {
    return !product.recipeId && (category === "all" || product.category === category) && `${productLabel(product)} ${product.category} ${productCategoryLabel(product)} ${product.pack} ${supplierName(product.supplierId)}`.toLowerCase().includes(query.trim().toLowerCase());
  });
  const [sort, setSort] = useState<LedgerSort>("category");
  const effectiveSort = !showPrices && sort.startsWith("value") ? "category" : sort;
  const orderedProducts = sortLedgerProducts(filteredProducts, activeSiteIds, effectiveSort, showPrices);
  // A global value sort must not silently restart within each category.
  const ledgerSections = effectiveSort === "category" ? productSections(orderedProducts) : [{ label: effectiveSort === "value-desc" ? "Stock value · highest first" : effectiveSort === "value-asc" ? "Stock value · lowest first" : "Products · name", products: orderedProducts }];
  const selectedMovements = selectedProduct ? data.documents.flatMap((document) => {
    if (!activeSiteIds.includes(document.siteId) || document.status !== "Approved" || document.type === "Invoice") return [];
    const lines = document.lines.filter((line) => line.productId === selectedProduct.id);
    if (!lines.length) return [];
    return [{
      document,
      quantity: lines.reduce((sum, line) => sum + (document.type === "Credit note" || line.credit ? -Math.abs(line.quantity) : Math.abs(line.quantity)), 0),
      value: lines.reduce((sum, line) => sum + (document.type === "Credit note" || line.credit ? -Math.abs(line.lineTotal) : Math.abs(line.lineTotal)), 0),
    }];
  }).sort((a, b) => b.document.date.localeCompare(a.document.date)) : [];
  const selectedTransfers = selectedProduct ? data.transfers.filter((transfer) => transfer.productId === selectedProduct.id && (activeSiteIds.includes(transfer.fromSiteId) || activeSiteIds.includes(transfer.toSiteId))).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const downloadTransferSheet = (transfer: StockTransfer) => {
    const product = data.products.find((item) => item.id === transfer.productId);
    downloadStockTransferSheet({
      recordOnly: transfer.recordOnly,
      reference: transfer.id,
      date: transfer.date,
      fromSite: (transfer.fromSiteName ?? siteName(transfer.fromSiteId)),
      fromLocation: transfer.fromLocation ?? "Pub stock",
      toSite: (transfer.toSiteName ?? siteName(transfer.toSiteId)),
      toLocation: transfer.toLocation ?? "Pub stock",
      product: product ? productLabel(product) : "Removed product",
      pack: product?.pack ?? "",
      quantity: transferDisplay(transfer).quantity,
      unit: transferDisplay(transfer).unit,
      transferredBy: transfer.transferredBy,
      notes: `${transferStatusLabel(transfer)}${transfer.notes ? ` · ${transfer.notes}` : ""}`,
    });
  };

  const metrics = (product: Product) => {
    const opening = activeSiteIds.reduce((sum, id) => sum + (product.opening[id] ?? 0), 0);
    const closing = activeSiteIds.reduce((sum, id) => sum + (product.stock[id] ?? 0), 0);
    const approved = data.documents.filter((document) => activeSiteIds.includes(document.siteId) && document.status === "Approved");
    const deliveries = approved.filter((document) => document.type === "Delivery note").reduce((sum, document) => sum + document.lines.filter((line) => line.productId === product.id && !line.credit).reduce((lineSum, line) => lineSum + Math.abs(line.quantity), 0), 0);
    const credits = approved.filter((document) => document.type === "Credit note" || document.type === "Delivery note").reduce((sum, document) => sum + document.lines.filter((line) => line.productId === product.id && (document.type === "Credit note" || line.credit)).reduce((lineSum, line) => lineSum + Math.abs(line.quantity), 0), 0);
    let transfersIn = 0, transfersOut = 0;
    const transfers = data.transfers.reduce((sum, transfer) => {
      if (transfer.productId !== product.id) return sum;
      const movements = transferMovements(transfer).filter((movement) => activeSiteIds.includes(movement.siteId));
      for (const movement of movements) {
        if (movement.quantity > 0) transfersIn += movement.quantity;
        else transfersOut -= movement.quantity;
      }
      return sum + movements.reduce((total, movement) => total + movement.quantity, 0);
    }, 0);
    return { opening, deliveries, credits, transfers, transfersIn, transfersOut, closing, usage: Math.max(0, opening + deliveries - credits + transfers - closing), value: closing * product.cost };
  };
  const exportLedger = () => downloadCsv("cellarbook-stock-ledger.csv", [["Product", "Category", "Pack", "Opening", "Deliveries in", "Credits out", "Transfers", "Theoretical usage", "Closing", ...(showPrices ? ["Value"] : [])], ...ledgerSections.flatMap((section) => section.products).map((product) => {
    const row = metrics(product);
    return [productLabel(product), productCategoryLabel(product), product.pack, row.opening, row.deliveries, row.credits, row.transfers, row.usage, row.closing, ...(showPrices ? [row.value.toFixed(2)] : [])];
  })]);
  const recentTransfers = ledgerTransfers(data.transfers, activeSiteIds);
  const exportTransfers = () => downloadCsv("cellarbook-ledger-transfers.csv", [["Reference", "Date", "Product", "Quantity", "Unit", "Sending pub", "Sending area", "Receiving pub", "Receiving area", "Direction", "Status", "Sent by", "Received / rejected by", "Receipt time", "Notes"], ...recentTransfers.map(t => [t.id, t.date, data.products.find(p => p.id === t.productId)?.name ?? "Removed product", transferDisplay(t).quantity, transferDisplay(t).unit, t.fromSiteName ?? siteName(t.fromSiteId), t.fromLocation ?? "Pub stock", t.toSiteName ?? siteName(t.toSiteId), t.toLocation ?? "Pub stock", transferDirection(t, activeSiteIds), transferStatusLabel(t), t.transferredBy, t.receivedBy ?? "", t.receivedAt ?? "", t.notes])]);

  return (
    <div className="space-y-5">
      <LedgerRefresh />
      <PendingTransfersPanel />
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Live stock position</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">Every approved note moves the closing quantity for its pub. Choose a product to follow the paper trail behind its balance.</p></div><div className="flex flex-wrap gap-2">{canDo("transfer-stock") && transferSites.length > 0 && <Button variant="outline" className="h-9 gap-2" onClick={() => setTransferOpen(true)}><ArrowRightLeft size={15} /> Record transfer</Button>}<Button variant="outline" className="h-9 gap-2" onClick={exportLedger}><Download size={15} /> Export CSV</Button><Button variant="outline" nativeButton={false} render={<Link href="/stock-take" />} className="h-9 gap-2">Count stock <ChevronRight size={15} /></Button></div></section>

      <section className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Products on ledger</p><p className="mt-2 font-heading text-3xl tabular-nums">{formatQuantity(siteProducts.length)}</p><p className="mt-1 text-[10px] text-muted-foreground">Across {formatQuantity(activeSiteIds.length)} {activeSiteIds.length === 1 ? "site" : "sites"}</p></article>
        <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Units in stock</p><p className="mt-2 font-heading text-3xl tabular-nums">{formatQuantity(siteProducts.reduce((sum, product) => sum + activeSiteIds.reduce((siteSum, id) => siteSum + (product.stock[id] ?? 0), 0), 0))}</p><p className="mt-1 text-[10px] text-muted-foreground">Current on-hand quantities</p></article>
        <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Stock value on hand</p><p className="mt-2 font-heading text-3xl tabular-nums">{showPrices ? money(siteProducts.reduce((sum, product) => sum + metrics(product).value, 0)) : "••••••"}</p><p className="mt-1 text-[10px] text-muted-foreground">{showPrices ? "At latest catalogue cost" : "Hidden for this role"}</p></article>
      </section>

      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Stock movement ledger</p><h3 className="mt-1 font-heading text-[22px]">{siteId === "group" ? "All selected pubs" : siteName(siteId)}</h3></div>
          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_135px] items-center gap-2 sm:w-auto sm:grid-cols-[minmax(160px,220px)_135px]"><div className="relative flex h-9 min-w-0 items-center"><Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 shrink-0 text-muted-foreground" /><Input aria-label="Search products" placeholder="Find a product…" value={query} onChange={(event) => setQuery(event.target.value)} className="h-9 pl-9" /></div><Select value={category} onValueChange={(value) => setCategory(value ?? "all")}><SelectTrigger aria-label="Filter by category" className="h-9 w-full data-[size=default]:h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 sm:px-5"><span className="text-xs font-medium">Sort ledger</span><Select value={effectiveSort} onValueChange={value => value && setSort(value as LedgerSort)}><SelectTrigger aria-label="Sort ledger items" className="w-full sm:w-64"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="category">Category groups</SelectItem><SelectItem value="name">Product name</SelectItem>{showPrices && <><SelectItem value="value-desc">Stock value · highest first</SelectItem><SelectItem value="value-asc">Stock value · lowest first</SelectItem></>}</SelectContent></Select><p className="text-xs text-muted-foreground">Stock value = current on-hand quantity × catalogue cost for selected pubs. Export follows this order.</p></div>
        <div className="hidden overflow-x-auto xl:block">
          <Table className="min-w-[1000px] text-xs"><TableHeader><TableRow className="bg-muted/50 hover:bg-muted/50"><TableHead className="px-5 py-3 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Product</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Opening</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Deliveries in</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Credits out</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Transfers</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Usage</TableHead><TableHead className="px-3 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Closing</TableHead><TableHead className="px-5 py-3 text-right text-[9px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Value</TableHead></TableRow></TableHeader>
            {ledgerSections.map(({ label: group, products: groupProducts }) => {
              if (!groupProducts.length) return null;
              return <TableBody key={group}><TableRow className="bg-background/60 hover:bg-background/60"><TableHead colSpan={8} className="px-5 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary">{group} <span className="ml-1 font-normal text-muted-foreground">{formatQuantity(groupProducts.length)} products</span></TableHead></TableRow>{groupProducts.map((product) => {
                const row = metrics(product);
                return <TableRow key={product.id} className="cursor-pointer" onClick={() => setSelectedProduct(product)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedProduct(product); } }} tabIndex={0} aria-label={`View movements for ${productLabel(product)}`}>
                  <TableCell className="max-w-[260px] px-5 py-3"><span className="block truncate font-semibold">{productLabel(product)}{product.archived ? <span className="ml-1 text-[9px] font-normal text-muted-foreground">Removed</span> : null}</span><span className="block truncate text-[10px] text-muted-foreground">{product.pack} · {supplierName(product.supplierId)}</span></TableCell><TableCell className="px-3 py-3 text-right tabular-nums">{formatQuantity(row.opening)}</TableCell><TableCell className="px-3 py-3 text-right tabular-nums text-success">+{formatQuantity(row.deliveries)}</TableCell><TableCell className="px-3 py-3 text-right tabular-nums text-warning">−{formatQuantity(row.credits)}</TableCell><TableCell className={`px-3 py-3 text-right tabular-nums ${row.transfers > 0 ? "text-success" : row.transfers < 0 ? "text-warning" : "text-muted-foreground"}`}>{row.transfers > 0 ? "+" : ""}{formatQuantity(row.transfers)}<span className="mt-1 block text-[9px] text-muted-foreground">In / returned {formatQuantity(row.transfersIn)} · Out {formatQuantity(row.transfersOut)}</span></TableCell><TableCell className="px-3 py-3 text-right tabular-nums">{formatQuantity(row.usage)}</TableCell><TableCell className="px-3 py-3 text-right font-bold tabular-nums">{formatQuantity(row.closing)} <span className="font-normal text-muted-foreground">{product.unit}</span></TableCell><TableCell className="px-5 py-3 text-right font-semibold tabular-nums">{showPrices ? money(row.value) : "••••"}</TableCell>
                </TableRow>;
              })}</TableBody>;
            })}
          </Table>
        </div>

        <div className="divide-y divide-border xl:hidden">
          {filteredProducts.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">No products match your search.</p> : ledgerSections.map(({ label: group, products: items }) => {
            return items.length ? <div key={group}><div className="bg-muted/40 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-primary">{group} · {formatQuantity(items.length)}</div>{items.map((product) => {
              const row = metrics(product);
              return <button key={product.id} type="button" onClick={() => setSelectedProduct(product)} className="block w-full min-w-0 p-4 text-left hover:bg-muted/35"><span className="flex min-w-0 items-start justify-between gap-2"><span className="min-w-0"><span className="block truncate text-sm font-semibold">{productLabel(product)}{product.archived ? <span className="ml-1 text-[9px] font-normal text-muted-foreground">Removed</span> : null}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{product.pack} · {supplierName(product.supplierId)}</span></span><ChevronRight size={16} className="mt-1 shrink-0 text-muted-foreground" /></span><span className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><span className="rounded-sm bg-background px-2 py-1.5"><span className="block text-[9px] text-muted-foreground">Opening</span><span className="font-semibold tabular-nums">{formatQuantity(row.opening)}</span></span><span className="rounded-sm bg-success/5 px-2 py-1.5"><span className="block text-[9px] text-muted-foreground">Delivered</span><span className="font-semibold tabular-nums text-success">+{formatQuantity(row.deliveries)}</span></span><span className="rounded-sm bg-warning/5 px-2 py-1.5"><span className="block text-[9px] text-muted-foreground">Credits out</span><span className="font-semibold tabular-nums text-warning">−{formatQuantity(row.credits)}</span></span><span className="rounded-sm bg-accent/45 px-2 py-1.5"><span className="block text-[9px] text-muted-foreground">Transfers</span><span className={`font-semibold tabular-nums ${row.transfers > 0 ? "text-success" : row.transfers < 0 ? "text-warning" : "text-muted-foreground"}`}>{row.transfers > 0 ? "+" : ""}{formatQuantity(row.transfers)}</span><span className="block text-[9px] text-muted-foreground">In / returned {formatQuantity(row.transfersIn)} · Out {formatQuantity(row.transfersOut)}</span></span></span><span className="mt-2 flex items-center justify-between text-xs"><span className="text-muted-foreground">Closing balance <strong className="ml-1 text-foreground">{formatQuantity(row.closing)} {product.unit}</strong></span><strong className="tabular-nums">{showPrices ? money(row.value) : "••••"}</strong></span></button>;
            })}</div> : null;
          })}
        </div>
        {filteredProducts.length === 0 && <div className="hidden p-8 text-center text-sm text-muted-foreground xl:block">No products match your search.</div>}
        <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/25 px-4 py-3 text-[10px] text-muted-foreground sm:px-5"><span>Opening + deliveries − credits ± transfers − usage = closing</span><span className="shrink-0">{showPrices ? "Values at current cost" : "Quantities view"}</span></div>
      </section>

      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="border-b border-border px-4 py-4 sm:px-5"><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Movement history</p><h3 className="mt-1 font-heading text-[22px]">Stock transfers · {recentTransfers.length}</h3><p className="mt-1 text-xs text-muted-foreground">All saved movements involving the selected pubs, newest dispatch first. Between two selected pubs, net transfers cancel once accepted; use From/To below to see where stock went. Incoming stock is added only on acceptance. Other supplier product records are not merged.</p><Button variant="outline" size="sm" className="mt-3" onClick={exportTransfers} disabled={!recentTransfers.length}>Export transfer history CSV</Button></div>
        {recentTransfers.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">No stock transfers recorded yet.</p> : <div className="divide-y divide-border">{recentTransfers.map((transfer) => <article key={transfer.id} className="flex min-w-0 items-start gap-3 px-4 py-3 sm:px-5"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-sm bg-accent/45 text-primary"><ArrowRightLeft size={15} /></span><div className="min-w-0 flex-1"><p className="break-words text-xs font-semibold">{transferDirection(transfer, activeSiteIds)}</p><p className="mt-1 break-words text-xs">From: {transfer.fromSiteName ?? siteName(transfer.fromSiteId)} · {transfer.fromLocation ?? "Pub stock"}</p><p className="mt-1 break-words text-xs">To: {transfer.toSiteName ?? siteName(transfer.toSiteId)} · {transfer.toLocation ?? "Pub stock"}</p><p className="mt-1 truncate text-xs">{data.products.find((product) => product.id === transfer.productId)?.name ?? "Removed product"} · {formatQuantity(transferDisplay(transfer).quantity)} {transferDisplay(transfer).unit}</p><p className="mt-1 break-words text-[10px] text-muted-foreground">{transferStatusLabel(transfer)} · {dateLabel(transfer.date)} · moved by {transfer.transferredBy}{transfer.notes ? ` · ${transfer.notes}` : ""}</p></div><Button variant="outline" className="h-8 shrink-0 gap-1.5 px-2 text-xs" aria-label="Download stock transfer sheet" onClick={() => downloadTransferSheet(transfer)}><Download size={13} /> Sheet</Button></article>)}</div>}
      </section>

      <SupplierCostComparison />

      <Dialog open={Boolean(selectedProduct)} onOpenChange={(open) => { if (!open) setSelectedProduct(null); }}>
        <DialogContent className="max-h-[88dvh] max-w-xl overflow-y-auto">
          {selectedProduct && <><DialogHeader><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><Boxes size={14} /> Product trail</div><DialogTitle className="font-heading text-2xl">{productLabel(selectedProduct)}</DialogTitle><DialogDescription>{selectedProduct.pack} · {supplierName(selectedProduct.supplierId)} · {siteId === "group" ? `${activeSiteIds.length} selected sites` : siteName(siteId)}</DialogDescription></DialogHeader>
            <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/45 p-3 text-xs"><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">On hand</span><p className="mt-1 font-heading text-xl tabular-nums">{formatQuantity(activeSiteIds.reduce((sum, id) => sum + (selectedProduct.stock[id] ?? 0), 0))} <span className="font-sans text-xs">{selectedProduct.unit}</span></p></div><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">Par level</span><p className="mt-1 font-heading text-xl tabular-nums">{formatQuantity(activeSiteIds.reduce((sum, id) => sum + parForSite(selectedProduct, id), 0))}</p></div><div><span className="text-[9px] uppercase tracking-wide text-muted-foreground">Current cost</span><p className="mt-1 font-heading text-xl tabular-nums">{showPrices ? money(selectedProduct.cost) : "•••"}</p></div></div>
            <div className="space-y-2"><p className="text-xs font-semibold">Source documents</p>{selectedMovements.length === 0 ? <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No matching documents in the selected period.</p> : selectedMovements.map(({ document, quantity, value }) => <Link key={document.id} href={`/documents/${document.id}`} onClick={() => setSelectedProduct(null)} className="flex min-w-0 items-center gap-3 rounded-md border border-border p-3 hover:bg-muted/45"><span className={`grid size-8 shrink-0 place-items-center rounded-sm ${document.type === "Credit note" ? "bg-warning/10 text-warning" : "bg-success/10 text-success"}`}>{document.type === "Credit note" ? <ArrowDownRight size={16} /> : <ArrowUpRight size={16} />}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{supplierName(document.supplierId)} · {document.number}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{dateLabel(document.date)} · {siteName(document.siteId)} · {formatQuantity(quantity)} units</span></span><span className="hidden shrink-0 sm:block"><CellarStatus status={document.status} /></span>{showPrices && <span className="shrink-0 text-xs font-semibold tabular-nums">{money(value)}</span>}</Link>)}</div>
            <div className="space-y-2"><p className="text-xs font-semibold">Stock transfers</p>{selectedTransfers.length === 0 ? <p className="rounded-md border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No transfers recorded for this product.</p> : selectedTransfers.map((transfer) => <div key={transfer.id} className="flex min-w-0 items-center gap-3 rounded-md border border-border p-3"><span className="grid size-8 shrink-0 place-items-center rounded-sm bg-accent/45 text-primary"><ArrowRightLeft size={15} /></span><span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-xs font-semibold">{(transfer.fromSiteName ?? siteName(transfer.fromSiteId))} · {transfer.fromLocation ?? "Pub stock"} → {(transfer.toSiteName ?? siteName(transfer.toSiteId))} · {transfer.toLocation ?? "Pub stock"}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{transferStatusLabel(transfer)} · {dateLabel(transfer.date)} · {formatQuantity(transferDisplay(transfer).quantity)} {transferDisplay(transfer).unit} · moved by {transfer.transferredBy}{transfer.notes ? ` · ${transfer.notes}` : ""}</span></span><Button variant="outline" className="h-8 shrink-0 gap-1.5 px-2 text-xs" aria-label="Download stock transfer sheet" onClick={() => downloadTransferSheet(transfer)}><Download size={13} /> Sheet</Button></div>)}</div>
          </>}
        </DialogContent>
      </Dialog>
      {transferOpen && <SiteTransferDialog sites={transferSites} products={data.products.filter((product) => !product.archived && !product.recipeId)} defaultFromSiteId={activeSiteIds.find((id) => transferSites.some((site) => site.id === id)) ?? transferSites[0]?.id ?? ""} onClose={() => setTransferOpen(false)} />}
    </div>
  );
}
