import { servingCostLines } from "@/lib/cellar-serving-cost";
import { jsPDF } from "jspdf";
import { parForSite, productLabel, productUnitLabel, type Product, type Site, type Supplier } from "@/lib/cellar-data";
import { productSections, productCategoryLabel } from "@/lib/cellar-draught-types";
import { productSizeGroups } from "@/lib/cellar-product-sizes";
import { dateLabel, formatQuantity, money } from "@/lib/cellar-utils";

interface StockPricePdfOptions {
  products: Product[];
  sites: Site[];
  suppliers: Supplier[];
  showPrices: boolean;
}

/** One section per permitted/selected pub; the caller supplies the filtered catalogue. */
export function createStockPricePdf({ products, sites, suppliers, showPrices }: StockPricePdfOptions): jsPDF {
  if (!showPrices) throw new Error("Viewing supplier prices is required for this export.");
  if (!sites.length) throw new Error("Choose an assigned pub before exporting.");
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const left = 36;
  const right = width - 36;
  const bottom = height - 36;
  const generated = dateLabel(new Date().toISOString().slice(0, 10));
  const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
  let y = 116;
  const header = (site: Site) => {
    pdf.setTextColor(0);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(17);
    pdf.text("CellarBook - Stock and supplier price list", left, 34);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(pdf.splitTextToSize(`${site.name} | Generated ${generated}`, right - left).slice(0, 2), left, 54);
    pdf.setFontSize(8);
    pdf.text("Current catalogue costs, not selling prices. Pint/measure costs are before wastage. Each size keeps separate stock.", left, 82);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text("PRODUCT / CATEGORY", left + 4, 103);
    pdf.text("PACK / UNIT", 285, 103);
    pdf.text("SUPPLIER", 430, 103);
    pdf.text("STOCK", 625, 103, { align: "right" });
    pdf.text("PAR", 685, 103, { align: "right" });
    pdf.text("UNIT COST", right - 4, 103, { align: "right" });
    pdf.setDrawColor(160);
    pdf.line(left, 109, right, 109);
    y = 116;
  };
  sites.forEach((site, siteIndex) => {
    if (siteIndex) pdf.addPage();
    header(site);
    const eligible = products.filter((product) => !product.archived && !product.recipeId && supplierById.get(product.supplierId)?.sites.includes(site.id));
    const ordered = productSections(eligible).flatMap((section) => productSizeGroups(section.products).flatMap((group) => group.products));
    let currentCategory = "";
    const categoryHeading = (label: string, continued = false) => {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setFillColor(242, 242, 242);
      pdf.rect(left, y - 2, right - left, 22, "F");
      pdf.text(`${label}${continued ? " (continued)" : ""}`, left + 4, y + 10);
      y += 28;
    };
    for (const product of ordered) {
      const category = productCategoryLabel(product);
      if (category !== currentCategory) {
        if (y + 80 > bottom) { pdf.addPage(); header(site); }
        categoryHeading(category);
        currentCategory = category;
      }
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      const columns: string[][] = [
        pdf.splitTextToSize(`${productLabel(product)}\n${productCategoryLabel(product)}`, 230),
        pdf.splitTextToSize(`${product.pack}\nper ${productUnitLabel(product)}${servingCostLines(product).map(line => `\n${line}`).join("")}`, 130),
        pdf.splitTextToSize(supplierById.get(product.supplierId)?.name ?? "Unknown supplier", 130),
      ];
      const maxLines = Math.max(...columns.map((lines) => lines.length));
      const linesPerPage = Math.floor((bottom - 116 - 44) / 12);
      for (let offset = 0; offset < maxLines; offset += linesPerPage) {
        const segments = columns.map((lines) => lines.slice(offset, offset + linesPerPage));
        const rowHeight = Math.max(40, Math.max(...segments.map((lines) => lines.length)) * 12 + 16);
        if (y + rowHeight > bottom) { pdf.addPage(); header(site); categoryHeading(currentCategory, true); }
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);
        segments.forEach((lines, index) => { if (lines.length) pdf.text(lines, [left + 4, 285, 430][index], y + 10); });
        if (offset === 0) {
          pdf.text(formatQuantity(product.stock[site.id] ?? 0), 625, y + 10, { align: "right" });
          pdf.text(formatQuantity(parForSite(product, site.id)), 685, y + 10, { align: "right" });
          pdf.text(money(product.cost), right - 4, y + 10, { align: "right" });
        }
        pdf.setDrawColor(210);
        pdf.line(left, y + rowHeight - 5, right, y + rowHeight - 5);
        y += rowHeight;
      }
    }
    if (!ordered.length) pdf.text("No stock items match these filters for this pub.", left, y + 12);
  });
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(`Page ${page} of ${pages} | Stock snapshot only - downloading does not change stock or prices`, left, height - 16);
  }
  return pdf;
}

export function downloadStockPricePdf(options: StockPricePdfOptions): void {
  createStockPricePdf(options).save(`cellarbook-stock-and-prices-${new Date().toISOString().slice(0, 10)}.pdf`);
}
