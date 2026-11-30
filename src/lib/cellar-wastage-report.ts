import { sortWastageReportRows, wastageCategoryHeading } from "@/lib/cellar-wastage-format";
import type { WastageTransferRow } from "@/lib/cellar-wastage-transfers";
import { jsPDF } from "jspdf";
export interface WastageReportRow {
  category: string;
  dateRange: string;
  entryCount: number;
  siteName: string;
  itemName: string;
  quantityLabel: string;
  estimatedValue: number;
}

interface WastageReportOptions {
  rows: WastageReportRow[];
  transfers?: WastageTransferRow[];
  fromDate: string;
  toDate: string;
  scopeName: string;
  showPrices: boolean;
  estimatedTotal: number;
}

const margin = 38;
const ink = [37, 43, 38] as const;
const green = [20, 53, 42] as const;
const muted = [104, 113, 106] as const;
const rule = [226, 222, 212] as const;
const brass = [192, 138, 46] as const;

function formatDate(value: string) {
  if (!value) return "Any date";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(value);
}

export function createWastageReportPdf(options: WastageReportOptions) {
  const { rows, fromDate, toDate, scopeName, showPrices, estimatedTotal } = options;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const columns = [
    { label: "DATE RANGE / ENTRIES", width: 92 },
    { label: "PUB", width: 63 },
    { label: "STOCK ITEM", width: 113 },
    { label: "TOTAL QUANTITY", width: 135 },
    ...(showPrices ? [{ label: "EST. VALUE", width: 70 }] : []),
  ];
  let y = 0;

  const drawHeader = (continued = false) => {
    pdf.setDrawColor(...rule);
    pdf.line(margin, 34, pageWidth - margin, 34);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...green);
    pdf.text("CELLARBOOK  /  WASTAGE REGISTER", margin, 26);
    if (continued) {
      pdf.setFontSize(9);
      pdf.text("Wastage report · continued", margin, 53);
    }
    y = continued ? 72 : 54;
  };

  const drawTableHead = () => {
    pdf.setFillColor(245, 242, 235);
    pdf.rect(margin, y, contentWidth, 21, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6.5);
    pdf.setTextColor(...muted);
    let x = margin + 5;
    columns.forEach((column) => {
      pdf.text(column.label, x, y + 13);
      x += column.width;
    });
    y += 24;
  };

  drawHeader();
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.setTextColor(...brass);
  pdf.text("CELLAR RECORDS", margin, 79);
  pdf.setFontSize(23);
  pdf.setTextColor(...green);
  pdf.text("Wastage report", margin, 108);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(...muted);
  pdf.text(`${scopeName}  ·  ${formatDate(fromDate)} — ${formatDate(toDate)}`, margin, 128);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(10);
  pdf.setTextColor(...ink);
  const entryTotal = rows.reduce((total, row) => total + row.entryCount, 0);
  pdf.text(`${rows.length} product ${rows.length === 1 ? "total" : "totals"} · ${entryTotal} ${entryTotal === 1 ? "entry" : "entries"}`, margin, 153);
  if (showPrices) {
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(...muted);
    pdf.text(`Estimated stock value: ${formatMoney(estimatedTotal)}`, margin, 166);
  }
  if (showPrices) {
    pdf.setFontSize(7);
    pdf.text("Draught: combined sizes; estimate at average current cost per litre across active sizes.", margin, 179);
  }
  y = showPrices ? 195 : 174;
  drawTableHead();

  let currentCategory = "";
  const drawCategory = (category: string) => {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(...green);
    pdf.text(wastageCategoryHeading(category), margin + 5, y + 14);
    y += 24;
  };
  sortWastageReportRows(rows).forEach((row) => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    const values = [`${row.dateRange}\n${row.entryCount} ${row.entryCount === 1 ? "entry" : "entries"}`, row.siteName, row.itemName, row.quantityLabel, ...(showPrices ? [formatMoney(row.estimatedValue)] : [])];
    const wrapped = values.map((value, index) => {
      pdf.setFont("helvetica", index === 3 || index === 4 ? "bold" : "normal");
      pdf.setFontSize(index === 3 ? 11 : index === 4 ? 9 : 8);
      return pdf.splitTextToSize(value, columns[index].width - 12);
    });
    const rowHeight = Math.max(38, ...wrapped.map((lines, index) => lines.length * (index === 3 ? 13 : 10) + 16));
    const newCategory = row.category !== currentCategory;
    if (y + rowHeight + (newCategory ? 24 : 0) > pageHeight - 40) {
      pdf.addPage();
      drawHeader(true);
      drawTableHead();
      drawCategory(row.category);
    } else if (newCategory) {
      drawCategory(row.category);
    }
    currentCategory = row.category;
    pdf.setDrawColor(...rule);
    pdf.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...ink);
    let x = margin + 5;
    wrapped.forEach((lines, index) => {
      pdf.setFont("helvetica", index === 3 || index === 4 ? "bold" : "normal");
      pdf.setFontSize(index === 3 ? 11 : index === 4 ? 9 : 8);
      pdf.text(lines, x, y + 15);
      x += columns[index].width;
    });
    y += rowHeight;
  });

  const transfers = options.transfers ?? [];
  if (transfers.length) {
    const transferHeader = (continued = false) => {
      pdf.setFont("helvetica", "bold"); pdf.setFontSize(15); pdf.setTextColor(...green);
      pdf.text(`Stock transfers${continued ? " - continued" : " (not wastage)"}`, margin, 45);
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(9); pdf.setTextColor(...ink);
      y = 65;
    };
    const line = (text: string) => {
      const lines: string[] = pdf.splitTextToSize(text, contentWidth - 10);
      for (const textLine of lines) {
        if (y > pageHeight - 45) { pdf.addPage(); transferHeader(true); }
        pdf.text(textLine, margin + 5, y); y += 12;
      }
    };
    pdf.addPage(); transferHeader();
    line(`${scopeName} | ${formatDate(fromDate)} - ${formatDate(toDate)}`);
    line(`${transfers.length} transfers. Separate from wastage totals.`);
    if (showPrices) {
      line("Estimated at current catalogue cost, not historical transfer-time cost.");
      line(`Estimated transfer cost: ${formatMoney(transfers.reduce((sum, row) => sum + (row.estimatedCost ?? 0), 0))}${transfers.some((row) => row.estimatedCost === null) ? " + unavailable costs" : ""}`);
    }
    for (const row of transfers) {
      y += 12;
      line(`${formatDate(row.date)} | ${row.itemName} | ${row.quantityLabel}`);
      line(`Status: ${row.status ?? "Completed (historical)"}`);
      line(`From: ${row.from}`); line(`Destination: ${row.to}`);
      line(`Transferred by: ${row.transferredBy}`);
      if (row.notes) line(`Notes: ${row.notes}`);
      if (showPrices) line(`Estimated cost: ${row.estimatedCost === null ? "Unavailable" : formatMoney(row.estimatedCost)}`);
    }
  }
  return pdf;
}

export function downloadWastageReportPdf(options: WastageReportOptions) {
  createWastageReportPdf(options).save(`cellarbook-wastage-${options.fromDate || "any-date"}-to-${options.toDate || "any-date"}.pdf`);
}
