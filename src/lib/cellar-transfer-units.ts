import { bottledDrinkCategories, inferCaseSize, type Product, type StockTransfer } from "@/lib/cellar-data";

export function transferCaseSize(product: Product): number | null {
  if (product.unit !== "case" || ![...bottledDrinkCategories, "Wine", "Spirits", "Soft Drinks"].includes(product.category)) return null;
  const size = product.bottlesPerCase ?? inferCaseSize(product.pack);
  return size && Number.isInteger(size) && size > 0 ? size : null;
}

export function individualTransferQuantity(product: Product, items: number): number | null {
  const size = transferCaseSize(product);
  return size && Number.isSafeInteger(items) && items > 0 ? items / size : null;
}

/** Historical rows without entry metadata retain their original stock-unit labels. */
export function transferDisplay(transfer: StockTransfer) {
  return transfer.itemQuantity !== undefined
    ? { quantity: transfer.itemQuantity, unit: "individual cans/bottles" }
    : { quantity: transfer.quantity, unit: transfer.unit };
}

export function validIndividualTransfer(transfer: StockTransfer, product?: Product): boolean {
  if (transfer.itemQuantity === undefined) return transfer.itemsPerCase === undefined;
  if (!Number.isSafeInteger(transfer.itemQuantity) || transfer.itemQuantity <= 0 || !Number.isInteger(transfer.itemsPerCase) || transfer.itemsPerCase! <= 0) return false;
  if (product && transferCaseSize(product) !== transfer.itemsPerCase) return false;
  return Math.abs(transfer.quantity - transfer.itemQuantity / transfer.itemsPerCase!) < 1e-10;
}

/** Missing status is a historical immediate transfer, already included in balances. */
export function transferMovements(transfer: StockTransfer): Array<{ siteId: string; date: string; quantity: number }> {
  if (transfer.recordOnly || transfer.fromSiteId === transfer.toSiteId) return [];
  const sent = { siteId: transfer.fromSiteId, date: transfer.date, quantity: -transfer.quantity };
  if (transfer.status === "Pending") return [sent];
  if (transfer.status === "Rejected") return [sent, { siteId: transfer.fromSiteId, date: transfer.receivedAt?.slice(0, 10) ?? transfer.date, quantity: transfer.quantity }];
  return [sent, { siteId: transfer.toSiteId, date: transfer.status === "Accepted" ? transfer.receivedAt?.slice(0, 10) ?? transfer.date : transfer.date, quantity: transfer.quantity }];
}

export function transferStatusLabel(transfer: StockTransfer): string {
  const receipt = `${transfer.receivedBy ? ` by ${transfer.receivedBy}` : ""}${transfer.receivedAt ? ` on ${transfer.receivedAt.slice(0, 10)}` : ""}`;
  if (transfer.recordOnly) {
    const state = transfer.status === "Pending" ? "Awaiting acceptance" : transfer.status ?? "Recorded";
    return `${state}${receipt} - record only (no stock adjustment)`;
  }
  if (transfer.status === "Pending") return "Awaiting acceptance (in transit)";
  if (transfer.status === "Rejected") return `Rejected${receipt} - returned to sender`;
  if (transfer.status === "Accepted") return `Accepted${receipt}`;
  return "Completed (historical / internal)";
}
