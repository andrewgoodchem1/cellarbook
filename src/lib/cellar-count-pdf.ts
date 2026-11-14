import { jsPDF } from "jspdf";
import { productLabel, productUnitLabel, type Product, type StockCount } from "@/lib/cellar-data";
import { productCategoryLabel } from "@/lib/cellar-draught-types";
import { dateLabel, formatQuantity } from "@/lib/cellar-utils";

interface CountPdfOptions {
  count: StockCount;
  products: Product[];
  siteName: string;
  blank: boolean;
}

/** Export only the selected sheet's saved product IDs, not today's supplier range. No prices. */
export function createStockCountPdf({ count, products, siteName, blank }: CountPdfOptions): jsPDF {
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 36;
  const right = width - margin;
  const bottom = height - 38;
  const productById = new Map(products.map((product) => [product.id, product]));
  let y = 128;
  const header = () => {
    pdf.setTextColor(0);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(17);
    pdf.text(blank ? "CellarBook - Blank stock count sheet" : "CellarBook - Stock count report", margin, 35);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(pdf.splitTextToSize(`${siteName} | ${dateLabel(count.date)} | ${count.type} | ${blank ? "For handwritten counting" : count.status}`, width - margin * 2).slice(0, 2), margin, 54);
    pdf.text(blank ? "Counted by: __________________________    Count date: __________________" : `Taken by: ${count.takenBy}`, margin, 86);
    pdf.setFontSize(9);
    pdf.setFont("helvetica", "bold");
    pdf.text("PRODUCT / CATEGORY", margin + 5, 112);
    pdf.text("PACK / UNIT", 325, 112);
    if (!blank) pdf.text("EXPECTED", 565, 112, { align: "right" });
    pdf.text("COUNTED", blank ? 615 : 660, 112, { align: "right" });
    pdf.text(blank ? "NOTES" : "VARIANCE", right - 5, 112, { align: "right" });
    pdf.setDrawColor(160);
    pdf.line(margin, 119, right, 119);
    y = 128;
  };
  header();
  for (const [productId, quantity] of Object.entries(count.quantities)) {
    const product = productById.get(productId);
    const name = product ? `${productLabel(product)}\n${productCategoryLabel(product)}` : `Unavailable product (${productId})`;
    const pack = product ? `${product.pack}\nper ${productUnitLabel(product)}` : "Unknown pack";
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    const nameLines: string[] = pdf.splitTextToSize(name, 270);
    const packLines: string[] = pdf.splitTextToSize(pack, 165);
    const rowHeight = Math.max(40, Math.max(nameLines.length, packLines.length) * 12 + 16);
    // Extremely long legacy labels are split across pages, never clipped or drawn off-page.
    const linesPerPage = Math.floor((bottom - 128 - 16) / 12);
    for (let offset = 0; offset < Math.max(nameLines.length, packLines.length); offset += linesPerPage) {
      const names = nameLines.slice(offset, offset + linesPerPage);
      const packs = packLines.slice(offset, offset + linesPerPage);
      const segmentHeight = Math.min(rowHeight, Math.max(40, Math.max(names.length, packs.length) * 12 + 16));
      if (y + segmentHeight > bottom) { pdf.addPage(); header(); }
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      if (names.length) pdf.text(names, margin + 5, y + 10);
      if (packs.length) pdf.text(packs, 325, y + 10);
      if (!blank && offset === 0) {
        const expected = count.expected[productId] ?? 0;
        pdf.text(formatQuantity(expected), 565, y + 10, { align: "right" });
        pdf.text(formatQuantity(quantity), 660, y + 10, { align: "right" });
        pdf.text(formatQuantity(quantity - expected), right - 5, y + 10, { align: "right" });
      }
      if (blank && offset === 0) {
        pdf.line(555, y + 20, 615, y + 20);
        pdf.line(650, y + 20, right - 5, y + 20);
      }
      pdf.setDrawColor(210);
      pdf.line(margin, y + segmentHeight - 5, right, y + segmentHeight - 5);
      y += segmentHeight;
    }
  }
  if (!Object.keys(count.quantities).length) pdf.text("No products on this sheet.", margin, y + 12);
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.text(`Page ${page} of ${pages} | ${blank ? "Blank counting copy - does not change saved counts" : "Quantities in each size's stock unit - no prices included"}`, margin, height - 17);
  }
  return pdf;
}

export function downloadStockCountPdf(options: CountPdfOptions): void {
  const safeSite = options.count.siteId.replace(/[^a-zA-Z0-9_-]/g, "-");
  createStockCountPdf(options).save(`stock-count-${safeSite}-${options.count.date}-${options.blank ? "blank" : "report"}.pdf`);
}
