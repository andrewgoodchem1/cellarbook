import { countLocationApplies } from "@/lib/cellar-count-locations";
import { areaChecked, productChecked } from "@/lib/cellar-count-progress";
import { draughtPackGallons, draughtCountBreakdown } from "@/lib/cellar-draught-count";
import { countSupplierSections } from "@/lib/cellar-count-sections";
import { jsPDF } from "jspdf";
import { productLabel, productUnitLabel, type Product, type StockCount, type Supplier } from "@/lib/cellar-data";
import { productCategoryLabel } from "@/lib/cellar-draught-types";
import { dateLabel, formatQuantity } from "@/lib/cellar-utils";

interface CountPdfOptions {
  count: StockCount;
  products: Product[];
  suppliers?: Supplier[];
  siteName: string;
  blank: boolean;
}

/** Export only the selected sheet's saved product IDs, not today's supplier range. No prices. */
export function createStockCountPdf({ count, products, suppliers = [], siteName, blank }: CountPdfOptions): jsPDF {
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
  const includedIds = Object.keys(count.quantities).filter((id) => !count.excludedProductIds?.includes(id));
  const selectedProducts = products.filter((product) => includedIds.includes(product.id));
  const sections = countSupplierSections(selectedProducts, suppliers).flatMap((supplier) => supplier.categories.map((category) => ({
    label: `${supplier.label} / ${category.label}`,
    ids: category.products.map((product) => product.id),
  })));
  const missingIds = includedIds.filter((id) => !productById.has(id));
  if (missingIds.length) sections.push({ label: "Unavailable products / Review required", ids: missingIds });
  const sectionHeading = (label: string, continued = false) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    const lines: string[] = pdf.splitTextToSize(`${label}${continued ? " (continued)" : ""}`, right - margin - 10);
    pdf.setFillColor(242, 242, 242);
    const headingHeight = lines.length * 12 + 12;
    pdf.rect(margin, y - 2, right - margin, headingHeight, "F");
    pdf.text(lines, margin + 5, y + 9);
    y += headingHeight + 4;
  };
  for (const section of sections) {
    // Keep a heading with at least one row, rather than leaving it at a page foot.
    if (y + 86 > bottom) { pdf.addPage(); header(); }
    sectionHeading(section.label);
    for (const productId of section.ids) {
      const quantity = count.quantities[productId];
      const product = productById.get(productId);
      const locationsText = (count.locations ?? []).map((area) => `${area.name}: ${!countLocationApplies(count, productId, area.id) ? "Not applicable (Cellar only)" : blank ? "________" : areaChecked(count, productId, area.id) ? formatQuantity(area.quantities[productId] ?? 0) : "Not checked"}`).join("\n");
      const name = product ? `${productLabel(product)}\n${productCategoryLabel(product)}${locationsText ? `\n${locationsText}` : ""}` : `Unavailable product (${productId})`;
      const capacity = product ? draughtPackGallons(product) : null;
      const checked = productChecked(count, productId);
      const breakdown = capacity && checked ? draughtCountBreakdown(quantity, capacity) : null;
      const draughtText = breakdown ? blank ? `\nFull ${product!.unit}s: ____\nUK gallons: ____` : `\nFull ${product!.unit}s: ${breakdown.full}\nUK gallons: ${formatQuantity(breakdown.gallons)}` : "";
      const pack = product ? `${product.pack}\nper ${productUnitLabel(product)}${draughtText}` : "Unknown pack";
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      const nameLines: string[] = pdf.splitTextToSize(name, 270);
      const packLines: string[] = pdf.splitTextToSize(pack, 165);
      const rowHeight = Math.max(40, Math.max(nameLines.length, packLines.length) * 12 + 16);
      // Extremely long legacy labels are split across pages, never clipped or drawn off-page.
      const headingLines = pdf.splitTextToSize(`${section.label} (continued)`, right - margin - 10).length;
      const linesPerPage = Math.max(1, Math.floor((bottom - 128 - headingLines * 12 - 32) / 12));
      for (let offset = 0; offset < Math.max(nameLines.length, packLines.length); offset += linesPerPage) {
        const names = nameLines.slice(offset, offset + linesPerPage);
        const packs = packLines.slice(offset, offset + linesPerPage);
        const segmentHeight = Math.min(rowHeight, Math.max(40, Math.max(names.length, packs.length) * 12 + 16));
        if (y + segmentHeight > bottom) { pdf.addPage(); header(); sectionHeading(section.label, true); }
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        if (names.length) pdf.text(names, margin + 5, y + 10);
        if (packs.length) pdf.text(packs, 325, y + 10);
        if (!blank && offset === 0) {
          const expected = count.expected[productId] ?? 0;
          pdf.text(formatQuantity(expected), 565, y + 10, { align: "right" });
          pdf.text(checked ? formatQuantity(quantity) : "Not checked", 660, y + 10, { align: "right" });
          pdf.text(checked ? formatQuantity(quantity - expected) : "Not checked", right - 5, y + 10, { align: "right" });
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
  }
  if (!includedIds.length) pdf.text("No products on this sheet.", margin, y + 12);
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
