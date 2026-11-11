import { jsPDF } from "jspdf";
export interface WastageReportRow {
  dateRange: string;
  entryCount: number;
  siteName: string;
  itemName: string;
  quantityLabel: string;
  estimatedValue: number;
}

interface WastageReportOptions {
  rows: WastageReportRow[];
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

export function downloadWastageReportPdf(options: WastageReportOptions) {
  const { rows, fromDate, toDate, scopeName, showPrices, estimatedTotal } = options;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const columns = [
    { label: "DATE RANGE / ENTRIES", width: 92 },
    { label: "PUB", width: 63 },
    { label: "STOCK ITEM", width: 113 },
    { label: "TOTAL QUANTITY", width: 90 },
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
  y = showPrices ? 187 : 174;
  drawTableHead();

  rows.forEach((row) => {
    const values = [`${row.dateRange}\n${row.entryCount} ${row.entryCount === 1 ? "entry" : "entries"}`, row.siteName, row.itemName, row.quantityLabel, ...(showPrices ? [formatMoney(row.estimatedValue)] : []), ""];
    const wrapped = values.map((value, index) => pdf.splitTextToSize(value, columns[index].width - 8).slice(0, 3));
    const rowHeight = Math.max(29, ...wrapped.map((lines) => lines.length * 8 + 10));
    if (y + rowHeight > pageHeight - 40) {
      pdf.addPage();
      drawHeader(true);
      drawTableHead();
    }
    pdf.setDrawColor(...rule);
    pdf.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...ink);
    let x = margin + 5;
    wrapped.forEach((lines, index) => {
      pdf.text(lines, x, y + 11);
      x += columns[index].width;
    });
    y += rowHeight;
  });

  pdf.save(`cellarbook-wastage-${fromDate || "any-date"}-to-${toDate || "any-date"}.pdf`);
}
