import { productLabel, type Product, type Site, type StockTransfer } from "@/lib/cellar-data";
import { formatQuantity } from "@/lib/cellar-utils";
import { transferDisplay, transferStatusLabel } from "@/lib/cellar-transfer-units";

export interface WastageTransferRow {
  id: string;
  date: string;
  itemName: string;
  quantityLabel: string;
  from: string;
  to: string;
  transferredBy: string;
  notes: string;
  status?: string;
  /** Current catalogue cost, not a historical transfer-time valuation. */
  estimatedCost: number | null;
}

export function wastageTransferRows(input: {
  transfers: StockTransfer[];
  products: Product[];
  sites: Site[];
  allowedSiteIds: string[];
  selectedSiteIds: string[];
  fromDate: string;
  toDate: string;
  showPrices: boolean;
}): WastageTransferRow[] {
  const { transfers, products, sites, allowedSiteIds, selectedSiteIds, fromDate, toDate, showPrices } = input;
  const location = (id: string, name?: string, pubName?: string) => `${sites.find((site) => site.id === id)?.name ?? pubName ?? "Removed pub"} · ${name || "Pub stock"}`;
  return transfers.filter((transfer) => (allowedSiteIds.includes(transfer.fromSiteId) || allowedSiteIds.includes(transfer.toSiteId))
    && (selectedSiteIds.includes(transfer.fromSiteId) || selectedSiteIds.includes(transfer.toSiteId))
    && (!fromDate || transfer.date >= fromDate) && (!toDate || transfer.date <= toDate))
    .sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`))
    .map((transfer) => {
      const product = products.find((item) => item.id === transfer.productId);
      const display = transferDisplay(transfer);
      const cost = product ? product.cost * transfer.quantity : NaN;
      return {
        id: transfer.id, date: transfer.date,
        itemName: product ? productLabel(product) : "Removed product",
        quantityLabel: `${formatQuantity(display.quantity)} ${display.unit}`,
        from: location(transfer.fromSiteId, transfer.fromLocation, transfer.fromSiteName),
        to: location(transfer.toSiteId, transfer.toLocation, transfer.toSiteName),
        transferredBy: transfer.transferredBy, notes: transfer.notes, status: transferStatusLabel(transfer),
        estimatedCost: showPrices && Number.isFinite(cost) ? cost : null,
      };
    });
}

export function wastageTransferCsv(rows: WastageTransferRow[], showPrices: boolean): string[][] {
  return [
    [], ["Stock transfers (not wastage)"],
    ...(showPrices ? [["Estimated at current catalogue cost; not historical transfer-time cost. Missing product costs are unavailable."]] : []),
    ["Date", "Stock item", "Quantity", "From", "Destination", "Transferred by", "Status", "Notes", ...(showPrices ? ["Estimated cost (GBP)"] : [])],
    ...rows.map((row) => [row.date, row.itemName, row.quantityLabel, row.from, row.to, row.transferredBy, row.status ?? "Completed (historical)", row.notes,
      ...(showPrices ? [row.estimatedCost === null ? "Unavailable" : row.estimatedCost.toFixed(2)] : [])]),
  ];
}
