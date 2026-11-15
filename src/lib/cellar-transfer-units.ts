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
