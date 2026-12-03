import { jsPDF } from "jspdf";

export interface CellarCleaningReportRow {
  dateRange: string;
  site: string;
  line: string;
  cleanCount: number;
  amountMl: number;
  methods: string;
  cleanedBy: string;
  checkedBy: string;
  nextDueDate: string;
  notes: string;
}

interface CellarCleaningReportOptions {
  rows: CellarCleaningReportRow[];
  fromDate: string;
  toDate: string;
  scopeName: string;
}

function displayDate(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function downloadCellarCleaningReportPdf({ rows, fromDate, toDate, scopeName }: CellarCleaningReportOptions) {
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const columns = [
    { label: "DATE RANGE / CLEANS", width: 32, get: (row: CellarCleaningReportRow) => `${row.dateRange}\n${row.cleanCount} cleans` },
    { label: "PUB", width: 24, get: (row: CellarCleaningReportRow) => row.site },
    { label: "LINE / PRODUCT", width: 30, get: (row: CellarCleaningReportRow) => row.line },
    { label: "TOTAL DRAW-OFF", width: 20, get: (row: CellarCleaningReportRow) => `${(row.amountMl / 568).toLocaleString("en-GB", { maximumFractionDigits: 2 })} pints` },
    { label: "METHODS / SOLUTIONS", width: 30, get: (row: CellarCleaningReportRow) => row.methods || "—" },
    { label: "CLEANED BY", width: 24, get: (row: CellarCleaningReportRow) => row.cleanedBy || "—" },
    { label: "CHECKED BY", width: 24, get: (row: CellarCleaningReportRow) => row.checkedBy || "—" },
    { label: "NEXT DUE", width: 21, get: (row: CellarCleaningReportRow) => displayDate(row.nextDueDate) },
    { label: "NOTES", width: 68, get: (row: CellarCleaningReportRow) => row.notes || "—" },
  ];
  const tableWidth = columns.reduce((total, column) => total + column.width, 0);
  let y = 47;

  const drawHeader = (continued = false) => {
    pdf.setDrawColor(226, 222, 212);
    pdf.line(margin, 25, pageWidth - margin, 25);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(20, 53, 42);
    pdf.text("CELLARBOOK  /  LINE-CLEANING REGISTER", margin, 19);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(104, 113, 106);
    pdf.text(`${scopeName} · ${displayDate(fromDate)} to ${displayDate(toDate)}`, margin, 34);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setTextColor(104, 113, 106);
    let x = margin;
    for (const column of columns) {
      pdf.text(column.label, x + 2, 43);
      x += column.width;
    }
    if (continued) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7);
      pdf.text("Continued", pageWidth - margin, 19, { align: "right" });
    }
    y = 48;
  };

  drawHeader();
  for (const [index, row] of rows.entries()) {
    const cellLines = columns.map((column) => pdf.splitTextToSize(column.get(row), column.width - 4) as string[]);
    const lineCount = Math.max(1, ...cellLines.map((lines) => lines.length));
    const rowHeight = Math.max(8, lineCount * 3.2 + 3);
    if (y + rowHeight > pageHeight - 12) {
      pdf.addPage("a4", "landscape");
      drawHeader(true);
    }
    if (index % 2 === 0) {
      pdf.setFillColor(245, 242, 235);
      pdf.rect(margin, y - 2, tableWidth, rowHeight, "F");
    }
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(37, 43, 38);
    let x = margin;
    for (const [columnIndex, column] of columns.entries()) {
      pdf.text(cellLines[columnIndex] ?? [], x + 2, y + 2);
      x += column.width;
    }
    y += rowHeight;
  }
  pdf.save("cellarbook-line-cleaning-report.pdf");
}
