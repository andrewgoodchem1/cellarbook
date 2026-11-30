import { sortWastageReportRows, spiritWastageQuantityLabel, wastageCategory, wastageCategoryHeading } from "@/lib/cellar-wastage-format";
import { productChecked } from "@/lib/cellar-count-progress";
import { transferDisplay, transferStatusLabel } from "@/lib/cellar-transfer-units";
import { jsPDF } from "jspdf";
import { getDocumentPhoto } from "@/lib/cellar-attachments";
import { productLabel } from "@/lib/cellar-data";
import type { CellarDocument, Product, Site, StockCount, StockTransfer, Supplier } from "@/lib/cellar-data";
import type { CleaningRecord, WastageRecord } from "@/lib/cellar-operations";

interface CellarReportPdfOptions {
  documents: CellarDocument[];
  counts: StockCount[];
  transfers: StockTransfer[];
  wastage: WastageRecord[];
  cleaning: CleaningRecord[];
  suppliers: Supplier[];
  sites: Site[];
  products: Product[];
  fromDate: string;
  toDate: string;
  showPrices: boolean;
}

interface CellarReportPdfResult {
  photosIncluded: number;
  photosMissing: number;
}

const pageMargin = 44;
const green = [20, 53, 42] as const;
const brass = [192, 138, 46] as const;
const ink = [37, 43, 38] as const;
const muted = [104, 113, 106] as const;
const rule = [226, 222, 212] as const;

function reportDate(value: string): string {
  if (!value) return "Not recorded";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);
}

function photoAsJpeg(photo: Blob): Promise<string> {
  return createImageBitmap(photo).then((bitmap) => {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      bitmap.close();
      throw new Error("Could not prepare a document photo for the report.");
    }
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.84);
  });
}

export async function downloadCellarReportPdf(options: CellarReportPdfOptions): Promise<CellarReportPdfResult> {
  const { documents, counts, transfers, wastage, cleaning, suppliers, sites, products, fromDate, toDate, showPrices } = options;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - pageMargin * 2;
  const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  const siteNames = new Map(sites.map((site) => [site.id, site.name]));
  const productNames = new Map(products.map((product) => [product.id, productLabel(product)]));
  let photosIncluded = 0;
  let photosMissing = 0;

  const drawTopRule = () => {
    pdf.setDrawColor(...rule);
    pdf.line(pageMargin, 37, pageWidth - pageMargin, 37);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...green);
    pdf.text("CELLARBOOK  /  CELLAR OPERATIONS", pageMargin, 28);
  };

  const drawDocumentTableHeader = (y: number) => {
    pdf.setFillColor(245, 242, 235);
    pdf.rect(pageMargin, y - 12, contentWidth, 22, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text("PRODUCT / DESCRIPTION", pageMargin + 8, y + 2);
    if (showPrices) {
      pdf.text("PACK", 340, y + 2);
      pdf.text("QTY", 405, y + 2, { align: "right" });
      pdf.text("UNIT COST", 477, y + 2, { align: "right" });
      pdf.text("LINE TOTAL", pageWidth - pageMargin - 8, y + 2, { align: "right" });
    } else {
      pdf.text("PACK", pageWidth - pageMargin - 88, y + 2);
      pdf.text("QTY", pageWidth - pageMargin - 8, y + 2, { align: "right" });
    }
  };

  const startContinuationPage = (document: CellarDocument, index: number) => {
    pdf.addPage();
    drawTopRule();
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(...green);
    pdf.text(`DOCUMENT ${String(index + 1).padStart(2, "0")}  /  ${document.number || "NUMBER NOT RECORDED"}  ·  CONTINUED`, pageMargin, 62);
    drawDocumentTableHeader(88);
    return 105;
  };

  drawTopRule();
  pdf.setTextColor(...brass);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.text("CELLAR RECORDS", pageMargin, 83);
  pdf.setTextColor(...green);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(27);
  pdf.text("Cellar operations report", pageMargin, 117);
  pdf.setTextColor(...muted);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  const rangeText = `${fromDate ? reportDate(fromDate) : "Earliest record"} — ${toDate ? reportDate(toDate) : "Latest record"}`;
  pdf.text(`Record date range: ${rangeText}`, pageMargin, 141);

  const includedSuppliers = [...new Set(documents.map((document) => supplierNames.get(document.supplierId) ?? "Unknown supplier"))].sort((a, b) => a.localeCompare(b));
  const supplierLines = pdf.splitTextToSize(`Suppliers: ${includedSuppliers.join(", ") || "None"}`, contentWidth);
  pdf.text(supplierLines, pageMargin, 160);

  const summaryY = 190 + (supplierLines.length - 1) * 12;
  pdf.setFillColor(245, 242, 235);
  pdf.rect(pageMargin, summaryY, contentWidth, 58, "F");
  pdf.setTextColor(...green);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.text(String(documents.length), pageMargin + 14, summaryY + 25);
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  pdf.text("DOCUMENTS", pageMargin + 14, summaryY + 42);
  const photoDocs = documents.filter((document) => document.sourcePhotoId).length;
  pdf.setTextColor(...green);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.text(String(photoDocs), pageMargin + 130, summaryY + 25);
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  pdf.text("SAVED PHOTOS", pageMargin + 130, summaryY + 42);
  if (showPrices) {
    pdf.setTextColor(...green);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text(formatMoney(documents.reduce((sum, document) => sum + document.total, 0)), pageWidth - pageMargin - 14, summaryY + 25, { align: "right" });
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text("TOTAL VALUE", pageWidth - pageMargin - 14, summaryY + 42, { align: "right" });
  } else {
    pdf.setTextColor(...green);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text("Prices hidden", pageWidth - pageMargin - 14, summaryY + 25, { align: "right" });
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text("BASED ON YOUR ROLE", pageWidth - pageMargin - 14, summaryY + 42, { align: "right" });
  }

  let summaryRowY = summaryY + 84;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.setTextColor(...green);
  pdf.text("INCLUDED DOCUMENTS", pageMargin, summaryRowY);
  summaryRowY += 18;
  documents.forEach((document) => {
    if (summaryRowY > pageHeight - 50) {
      pdf.addPage();
      drawTopRule();
      summaryRowY = 58;
    }
    pdf.setDrawColor(...rule);
    pdf.line(pageMargin, summaryRowY + 5, pageWidth - pageMargin, summaryRowY + 5);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...ink);
    const title = `${reportDate(document.date)}   ${document.type}   ${supplierNames.get(document.supplierId) ?? "Unknown supplier"}   ${document.number || "Number not recorded"}`;
    pdf.text(pdf.splitTextToSize(title, showPrices ? contentWidth - 80 : contentWidth)[0], pageMargin, summaryRowY);
    if (showPrices) pdf.text(formatMoney(document.total), pageWidth - pageMargin, summaryRowY, { align: "right" });
    summaryRowY += 19;
  });

  for (const [index, document] of documents.entries()) {
    pdf.addPage();
    drawTopRule();
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...brass);
    pdf.text(`DOCUMENT ${String(index + 1).padStart(2, "0")}  /  ${document.type.toUpperCase()}`, pageMargin, 62);
    pdf.setTextColor(...green);
    pdf.setFontSize(22);
    pdf.text(document.number || "Document number not recorded", pageMargin, 91);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(...muted);
    pdf.text(`${supplierNames.get(document.supplierId) ?? "Unknown supplier"}  ·  ${siteNames.get(document.siteId) ?? "Unknown site"}  ·  ${reportDate(document.date)}`, pageMargin, 111);
    pdf.text(`Delivery date ${reportDate(document.deliveryDate)}  ·  Status ${document.status}  ·  Uploaded by ${document.uploadedBy}`, pageMargin, 126);

    let rowY = 158;
    drawDocumentTableHeader(rowY);
    rowY += 27;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...ink);
    document.lines.forEach((line) => {
      const descriptionLines = pdf.splitTextToSize(line.description || "Unlabelled item", showPrices ? 265 : 325);
      const lineHeight = Math.max(18, descriptionLines.length * 11 + 7);
      if (rowY + lineHeight > pageHeight - 54) rowY = startContinuationPage(document, index);
      pdf.text(descriptionLines, pageMargin + 8, rowY);
      if (showPrices) {
        pdf.text(line.pack || "—", 340, rowY);
        pdf.text(String(line.quantity), 405, rowY, { align: "right" });
        pdf.text(formatMoney(line.unitCost), 477, rowY, { align: "right" });
        pdf.text(formatMoney(line.lineTotal), pageWidth - pageMargin - 8, rowY, { align: "right" });
      } else {
        pdf.text(line.pack || "—", pageWidth - pageMargin - 88, rowY);
        pdf.text(String(line.quantity), pageWidth - pageMargin - 8, rowY, { align: "right" });
      }
      rowY += lineHeight;
      pdf.setDrawColor(...rule);
      pdf.line(pageMargin, rowY - 5, pageWidth - pageMargin, rowY - 5);
    });

    if (document.lines.length === 0) {
      pdf.setFont("helvetica", "italic");
      pdf.setTextColor(...muted);
      pdf.text("No product lines were recorded.", pageMargin + 8, rowY + 4);
      rowY += 24;
    }

    if (showPrices && rowY < pageHeight - 115) {
      rowY += 12;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(...muted);
      pdf.text("Subtotal", pageWidth - pageMargin - 125, rowY);
      pdf.text(formatMoney(document.subtotal), pageWidth - pageMargin, rowY, { align: "right" });
      pdf.text("VAT", pageWidth - pageMargin - 125, rowY + 17);
      pdf.text(formatMoney(document.vat), pageWidth - pageMargin, rowY + 17, { align: "right" });
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(...green);
      pdf.text("Document total", pageWidth - pageMargin - 125, rowY + 39);
      pdf.text(formatMoney(document.total), pageWidth - pageMargin, rowY + 39, { align: "right" });
    }

    if (document.sourcePhotoId) {
      try {
        const photo = await getDocumentPhoto(document.sourcePhotoId);
        if (!photo) {
          photosMissing += 1;
          continue;
        }
        const imageData = await photoAsJpeg(photo);
        pdf.addPage();
        drawTopRule();
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(9);
        pdf.setTextColor(...brass);
        pdf.text(`ATTACHED PHOTO  /  DOCUMENT ${String(index + 1).padStart(2, "0")}`, pageMargin, 63);
        pdf.setFontSize(16);
        pdf.setTextColor(...green);
        pdf.text(document.number || "Document number not recorded", pageMargin, 89);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.setTextColor(...muted);
        pdf.text(`${supplierNames.get(document.supplierId) ?? "Unknown supplier"}  ·  ${reportDate(document.date)}`, pageMargin, 107);
        const imageBox = { x: pageMargin, y: 128, width: contentWidth, height: pageHeight - 175 };
        const imageDimensions = pdf.getImageProperties(imageData);
        const scale = Math.min(imageBox.width / imageDimensions.width, imageBox.height / imageDimensions.height);
        const width = imageDimensions.width * scale;
        const height = imageDimensions.height * scale;
        pdf.addImage(imageData, "JPEG", imageBox.x + (imageBox.width - width) / 2, imageBox.y + (imageBox.height - height) / 2, width, height);
        photosIncluded += 1;
      } catch {
        photosMissing += 1;
      }
    }
  }

  const drawTableSection = (title: string, headers: string[], widths: number[], rows: string[][], prominentQuantityIndex = -1) => {
    const drawSectionHeading = (continued = false) => {
      pdf.addPage();
      drawTopRule();
      pdf.setTextColor(...brass);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.text("CELLAR RECORDS", pageMargin, 63);
      pdf.setTextColor(...green);
      pdf.setFontSize(21);
      pdf.text(continued ? `${title} · continued` : title, pageMargin, 93);
      return 119;
    };

    const drawHeader = (y: number) => {
      pdf.setFillColor(245, 242, 235);
      pdf.rect(pageMargin, y - 12, contentWidth, 22, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7.5);
      pdf.setTextColor(...muted);
      let x = pageMargin;
      headers.forEach((header, index) => {
        pdf.text(header, x + 6, y + 2);
        x += widths[index];
      });
      return y + 22;
    };

    let rowY = drawSectionHeading();
    if (rows.length === 0) {
      pdf.setFont("helvetica", "italic");
      pdf.setFontSize(9);
      pdf.setTextColor(...muted);
      pdf.text("No records in this date range.", pageMargin, rowY + 12);
      return;
    }
    rowY = drawHeader(rowY);
    rows.forEach((row) => {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      const cellLines = row.map((cell, index) => {
        pdf.setFont("helvetica", index === prominentQuantityIndex ? "bold" : "normal");
        pdf.setFontSize(index === prominentQuantityIndex ? 11 : 8);
        return pdf.splitTextToSize(cell || "—", widths[index] - 12);
      });
      const rowHeight = Math.max(prominentQuantityIndex >= 0 ? 36 : 22, ...cellLines.map((lines, index) => lines.length * (index === prominentQuantityIndex ? 13 : 10) + (prominentQuantityIndex >= 0 ? 12 : 8)));
      if (rowY + rowHeight > pageHeight - 45) rowY = drawHeader(drawSectionHeading(true));
      pdf.setTextColor(...ink);
      let x = pageMargin;
      cellLines.forEach((lines, index) => {
        pdf.setFont("helvetica", index === prominentQuantityIndex ? "bold" : "normal");
        pdf.setFontSize(index === prominentQuantityIndex ? 11 : 8);
        pdf.text(lines, x + 6, rowY + (prominentQuantityIndex >= 0 ? 13 : 11));
        x += widths[index];
      });
      rowY += rowHeight;
      pdf.setDrawColor(...rule);
      pdf.line(pageMargin, rowY - 4, pageWidth - pageMargin, rowY - 4);
    });
  };

  const quantity = (value: number) => new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(value);
  const stockTakeRows = counts.flatMap((count) => Object.entries(count.quantities).filter(([id]) => !count.excludedProductIds?.includes(id)).map(([productId, counted]) => {
    const expected = count.expected[productId] ?? 0;
    const variance = counted - expected;
    return [
      `${siteNames.get(count.siteId) ?? "Unknown pub"} · ${reportDate(count.date)} · ${count.type} (${count.status})`,
      `${productNames.get(productId) ?? "Removed product"} · ${products.find((product) => product.id === productId)?.category ?? ""}`,
      quantity(expected),
      productChecked(count, productId) ? quantity(counted) : "Not checked",
      productChecked(count, productId) ? `${variance > 0 ? "+" : ""}${quantity(variance)}` : "Not checked",
    ];
  }));
  drawTableSection("Stocktake reports", ["PUB · DATE · TYPE", "PRODUCT · CATEGORY", "EXPECTED", "COUNTED", "VARIANCE"], [96, 160, 78, 78, contentWidth - 412], stockTakeRows);

  const categorisedWastage = sortWastageReportRows(wastage.map((record) => {
    const product = products.find((item) => item.id === record.productId);
    return {
      record,
      category: wastageCategory(product),
      itemName: record.itemName || productNames.get(record.productId) || "Unlabelled item",
      siteName: siteNames.get(record.siteId) ?? "Unknown pub",
      quantityLabel: spiritWastageQuantityLabel(record.quantity, record.unit, product) ?? `${quantity(record.quantity)} ${record.unit}`,
    };
  }));
  const wastageCategories = [...new Set(categorisedWastage.map((row) => row.category))];
  // Retain the explicit empty section when there are no matching entries.
  for (const category of wastageCategories.length ? wastageCategories : [""]) {
    const rows = categorisedWastage.filter((row) => row.category === category).map(({ record, itemName, siteName, quantityLabel }) => [
      reportDate(record.date), siteName, itemName, quantityLabel,
      record.reason ?? "", [record.recordedBy, record.notes].filter(Boolean).join(" · "),
    ]);
    drawTableSection(category ? `Wastage · ${wastageCategoryHeading(category)}` : "Wastage report", ["DATE", "PUB", "ITEM", "QUANTITY", "REASON", "RECORDED BY · NOTES"], [55, 55, 100, 112, 60, contentWidth - 382], rows, 3);
  }

  const configuredPints = (record: CleaningRecord) => sites
    .find((site) => site.id === record.siteId)
    ?.draughtLines?.find((line) => line.productId === record.productId)?.cleaningPints;
  const cleaningRows = cleaning.map((record) => {
    const linePints = configuredPints(record);
    const actualPints = record.amountMl === undefined ? null : record.amountMl / 568;
    const actualDrawOff = record.amountMl === undefined
      ? "Not recorded"
      : `${quantity(record.amountMl)} ml · ${quantity(actualPints ?? 0)} pints`;
    const details = [
      record.method,
      record.cleanedBy ? `Cleaned by ${record.cleanedBy}` : "",
      record.checkedBy ? `Checked by ${record.checkedBy}` : "",
      record.nextDueDate ? `Next due ${reportDate(record.nextDueDate)}` : "",
      record.notes,
    ].filter(Boolean).join(" · ");
    return [
      `${reportDate(record.date)} · ${record.time}`,
      siteNames.get(record.siteId) ?? "Unknown pub",
      record.lineName || productNames.get(record.productId) || "Draught line",
      linePints === undefined ? "Not set" : `${quantity(linePints)} pints / clean`,
      actualDrawOff,
      details,
    ];
  });
  drawTableSection("Line-cleaning report", ["DATE · TIME", "PUB", "BEER LINE", "SET PER CLEAN", "DRAW-OFF", "METHOD · STAFF · NOTES"], [58, 56, 78, 80, 92, contentWidth - 364], cleaningRows);

  const transferRows = transfers.map((transfer) => [
    reportDate(transfer.date),
    siteNames.get(transfer.fromSiteId) ?? transfer.fromSiteName ?? "Unknown pub",
    siteNames.get(transfer.toSiteId) ?? transfer.toSiteName ?? "Unknown pub",
    productNames.get(transfer.productId) ?? "Removed product",
    `${quantity(transferDisplay(transfer).quantity)} ${transferDisplay(transfer).unit}`,
    transfer.transferredBy,
    `${transferStatusLabel(transfer)}${transfer.notes ? ` · ${transfer.notes}` : ""}`,
  ]);
  drawTableSection("Site transfer report", ["DATE", "SENDING PUB", "RECEIVING PUB", "PRODUCT", "QUANTITY", "MOVED BY", "NOTE"], [54, 65, 65, 100, 60, 75, contentWidth - 419], transferRows);

  for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(...rule);
    pdf.line(pageMargin, pageHeight - 32, pageWidth - pageMargin, pageHeight - 32);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text("CellarBook · Combined cellar records", pageMargin, pageHeight - 18);
    pdf.text(`Page ${page} of ${pdf.getNumberOfPages()}`, pageWidth - pageMargin, pageHeight - 18, { align: "right" });
  }

  const fileRange = `${fromDate || "all-dates"}-to-${toDate || "all-dates"}`;
  pdf.save(`cellarbook-operations-${fileRange}.pdf`);
  return { photosIncluded, photosMissing };
}
