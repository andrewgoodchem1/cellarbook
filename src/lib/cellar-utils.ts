import { IN_HOUSE_SUPPLIER_ID, type CellarDocument, type DocumentStatus, type Product, type Site, type Supplier } from "@/lib/cellar-data";

export const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function money(value: number) {
  return currency.format(value);
}

export function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

export function supplierName(id: string, availableSuppliers: Supplier[] = []) {
  if (id === IN_HOUSE_SUPPLIER_ID) return "House-made";
  return availableSuppliers.find((supplier) => supplier.id === id)?.name ?? "Unknown supplier";
}

export function siteName(id: string, availableSites: Site[] = []) {
  return availableSites.find((site) => site.id === id)?.name ?? "Unknown site";
}

export function documentLinesTotal(document: CellarDocument) {
  return Number(document.lines.reduce((sum, line) => sum + line.lineTotal, 0).toFixed(2));
}

export function stockValue(product: Product, siteIds: string[]) {
  return siteIds.reduce((sum, siteId) => sum + (product.stock[siteId] ?? 0) * product.cost, 0);
}

export function statusClass(status: DocumentStatus) {
  const classes: Record<DocumentStatus, string> = {
    Uploaded: "border-info/30 bg-info/10 text-info",
    Scanning: "border-accent bg-accent text-accent-foreground",
    "Needs review": "border-warning/35 bg-warning/10 text-warning",
    Approved: "border-success/30 bg-success/10 text-success",
    Disputed: "border-destructive/30 bg-destructive/10 text-destructive",
  };
  return classes[status];
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((row) => row.map((cell) => `"${String(typeof cell === 'number' && !Number.isInteger(cell) ? cell.toFixed(2) : cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Display only. Keep whole counts whole; never round saved quantities or input values. */
export function formatQuantity(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}
