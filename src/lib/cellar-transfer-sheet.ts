import { jsPDF } from "jspdf";

export interface StockTransferSheetDetails {
  recordOnly?: boolean;
  items?: { product: string; pack: string; quantity: number; unit: string }[];
  reference: string;
  date: string;
  fromSite: string;
  fromLocation: string;
  toSite: string;
  toLocation: string;
  product: string;
  pack: string;
  quantity: number;
  unit: string;
  transferredBy: string;
  notes: string;
}

const margin = 48;
const green = [20, 53, 42] as const;
const ink = [37, 43, 38] as const;
const muted = [104, 113, 106] as const;
const rule = [226, 222, 212] as const;
const brass = [192, 138, 46] as const;

function displayDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.valueOf())
    ? value || "Not recorded"
    : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(parsed);
}

export function downloadStockTransferSheet(details: StockTransferSheetDetails): void {
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  const locationLine = (site: string, location: string) => `${site} · ${location || "Pub stock"}`;

  pdf.setTextColor(...green);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.text("CELLARBOOK  /  STOCK MOVEMENT", margin, 38);
  pdf.setDrawColor(...rule);
  pdf.line(margin, 50, pageWidth - margin, 50);

  pdf.setTextColor(...ink);
  pdf.setFontSize(24);
  pdf.text("Stock transfer sheet", margin, 92);
  pdf.setTextColor(...muted);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.text(`Reference  ${details.reference.slice(0, 12).toUpperCase()}`, margin, 114);
  pdf.text(`Transfer date  ${displayDate(details.date)}`, pageWidth - margin, 114, { align: "right" });

  pdf.setFillColor(245, 242, 235);
  pdf.roundedRect(margin, 140, contentWidth, 82, 6, 6, "F");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  pdf.text("FROM", margin + 16, 162);
  pdf.text("TO", margin + contentWidth / 2 + 14, 162);
  pdf.setFontSize(13);
  pdf.setTextColor(...ink);
  pdf.text(pdf.splitTextToSize(locationLine(details.fromSite, details.fromLocation), contentWidth / 2 - 40), margin + 16, 184);
  pdf.text(pdf.splitTextToSize(locationLine(details.toSite, details.toLocation), contentWidth / 2 - 40), margin + contentWidth / 2 + 14, 184);
  pdf.setDrawColor(...brass);
  pdf.setLineWidth(1.5);
  pdf.line(margin + contentWidth / 2, 155, margin + contentWidth / 2, 207);

  if (details.recordOnly) {
    pdf.setFontSize(9);
    pdf.setTextColor(...muted);
    pdf.text("Record only - no stock levels were adjusted.", margin, 241);
  }

  let y = 257;
  const tableHeader = () => {
    pdf.setFillColor(...green);
    pdf.roundedRect(margin, y, contentWidth, 27, 4, 4, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(255, 255, 255);
    pdf.text("STOCK ITEM", margin + 12, y + 17);
    pdf.text("QUANTITY", pageWidth - margin - 12, y + 17, { align: "right" });
    y += 40;
  };
  const nextPage = () => { pdf.addPage(); y = 55; };
  tableHeader();
  for (const item of details.items ?? [details]) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    const nameLines = pdf.splitTextToSize(item.product, contentWidth - 195);
    const quantityLines = pdf.splitTextToSize(`${item.quantity} ${item.unit}`, 155);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    const packLines = pdf.splitTextToSize(item.pack, contentWidth - 195);
    const textHeight = Math.max(nameLines.length, quantityLines.length) * 14;
    const height = textHeight + packLines.length * 11 + 20;
    if (y + height > 750) { nextPage(); tableHeader(); }
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.setTextColor(...ink);
    pdf.text(nameLines, margin + 12, y);
    pdf.setTextColor(...green);
    pdf.text(quantityLines, pageWidth - margin - 12, y, { align: "right" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(...muted);
    pdf.text(packLines, margin + 12, y + textHeight + 2);
    y += height;
    pdf.setDrawColor(...rule);
    pdf.line(margin, y - 10, pageWidth - margin, y - 10);
  }
  if (y + 50 > 750) nextPage();
  pdf.setFontSize(10);
  pdf.setTextColor(...ink);
  pdf.text(`Transferred by: ${details.transferredBy || "Not recorded"}`, margin + 12, y + 10);
  y += 40;
  if (details.notes.trim()) {
    pdf.setFont("helvetica", "bold");
    pdf.text("HANDOVER NOTE", margin + 12, y);
    y += 18;
    pdf.setFont("helvetica", "normal");
    for (const line of pdf.splitTextToSize(details.notes.trim(), contentWidth - 24)) {
      if (y > 750) nextPage();
      pdf.text(line, margin + 12, y);
      y += 14;
    }
  }
  if (y + 90 > 750) nextPage();
  const signatureY = Math.max(y + 10, 625);
  pdf.setDrawColor(...rule);
  pdf.line(margin + 8, signatureY + 40, margin + contentWidth / 2 - 22, signatureY + 40);
  pdf.line(margin + contentWidth / 2 + 22, signatureY + 40, pageWidth - margin - 8, signatureY + 40);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  pdf.text("Released by · signature / date", margin + 8, signatureY + 54);
  pdf.text("Received by · signature / date", margin + contentWidth / 2 + 22, signatureY + 54);

  pdf.setDrawColor(...rule);
  pdf.line(margin, 790, pageWidth - margin, 790);
  pdf.setFontSize(8);
  pdf.setTextColor(...muted);
  pdf.text("Keep this sheet with the receiving pub’s stock records.", margin, 807);
  pdf.save(`cellarbook-transfer-${details.date || "sheet"}-${details.reference.slice(0, 8)}.pdf`);
}
