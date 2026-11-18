import { normalizedPack } from "@/lib/cellar-product-sizes";
import { productLabel, type CellarDocument, type DocumentLine, type DocumentType, type Product, type Supplier, type UploadReviewDraft } from "@/lib/cellar-data";

export interface ExtractedSupplierLine {
  description: string;
  pack: string | null;
  quantity: number | null;
  unitCost: number | null;
  lineTotal: number | null;
}

export interface SupplierDocumentExtraction {
  supplierName: string | null;
  documentNumber: string | null;
  documentDate: string | null;
  deliveryDate: string | null;
  subtotal: number | null;
  vat: number | null;
  total: number | null;
  lines: ExtractedSupplierLine[];
}

interface CreateReviewDraftInput {
  filename: string;
  supplierId: string;
  siteId: string;
  type: DocumentType;
  products: Product[];
  suppliers: Supplier[];
  manual?: boolean;
  sequence?: number;
  extraction?: SupplierDocumentExtraction;
}

// The supplier boundary applies before searching or matching by product name.
export function productsForDocumentSupplier(products: Product[], supplierId: string, selectedId?: string | null): Product[] {
  return products.filter((product) => product.supplierId === supplierId && !product.recipeId && (!product.archived || product.id === selectedId));
}

export function clearOtherSupplierMatches(lines: DocumentLine[], products: Product[], supplierId: string): DocumentLine[] {
  return lines.map((line) => line.productId && !products.some((product) => product.id === line.productId && product.supplierId === supplierId && !product.recipeId)
    ? { ...line, productId: null }
    : line);
}

function normalizeProductName(value: string) {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function createExtractedLines(extraction: SupplierDocumentExtraction, products: Product[], type: DocumentType, seed: number): DocumentLine[] {
  const direction = type === "Credit note" ? -1 : 1;
  return extraction.lines.map((line, index) => {
    const normalizedDescription = normalizeProductName(line.description);
    const matches = products.filter((product) => normalizeProductName(productLabel(product)) === normalizedDescription);
    // Never guess between sizes: use the scanned pack when one is supplied.
    const scannedPack = line.pack ? normalizedPack(line.pack) : "";
    const sizedMatches = scannedPack ? matches.filter((product) => normalizedPack(product.pack) === scannedPack) : matches;
    const match = sizedMatches.length === 1 ? sizedMatches[0] : undefined;
    const quantity = Math.abs(line.quantity ?? 0) * direction;
    const unitCost = Math.abs(line.unitCost ?? 0);
    const sourceLineTotal = line.lineTotal ?? (line.quantity !== null && line.unitCost !== null ? line.quantity * line.unitCost : 0);
    const lineTotal = Math.abs(sourceLineTotal) * direction;
    return {
      id: `line-${seed}-${index}`,
      description: line.description,
      productId: match?.id ?? null,
      pack: line.pack ?? match?.pack ?? "",
      quantity,
      unitCost,
      lineTotal: Number(lineTotal.toFixed(2)),
      credit: type === "Credit note",
    };
  });
}

export function createReviewDraft(input: CreateReviewDraftInput): UploadReviewDraft {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const seed = now.getTime() + (input.sequence ?? 0);
  const extraction = input.manual ? undefined : input.extraction;
  const normalizedScannedSupplier = extraction?.supplierName ? normalizeProductName(extraction.supplierName) : "";
  const matchedSupplier = normalizedScannedSupplier
    ? input.suppliers.find((item) => {
      const normalizedName = normalizeProductName(item.name);
      return normalizedScannedSupplier === normalizedName
        || (normalizedName.length >= 5 && normalizedScannedSupplier.includes(normalizedName));
    })
    : undefined;
  const supplier = input.suppliers.find((item) => item.id === input.supplierId) ?? matchedSupplier;
  const supplierProducts = productsForDocumentSupplier(input.products, supplier?.id ?? input.supplierId);
  const lines = input.manual || !extraction ? [] : createExtractedLines(extraction, supplierProducts, input.type, seed);
  const direction = input.type === "Credit note" ? -1 : 1;
  const hasAllLineTotals = Boolean(extraction?.lines.length) && extraction?.lines.every((line) => line.lineTotal !== null);
  const calculatedSubtotal = Number(lines.reduce((sum, line) => sum + line.lineTotal, 0).toFixed(2));
  const subtotalValue = extraction?.subtotal ?? (hasAllLineTotals ? calculatedSubtotal : 0);
  const vatValue = extraction?.vat ?? 0;
  const totalValue = extraction?.total ?? (extraction?.subtotal !== null && extraction?.subtotal !== undefined && extraction.vat !== null && extraction.vat !== undefined
    ? extraction.subtotal + extraction.vat
    : 0);
  const warnings: string[] = [];

  if (extraction) {
    if (!extraction.supplierName) warnings.push("Supplier name could not be read; check the selected supplier.");
    else if (!matchedSupplier) warnings.push(`Supplier “${extraction.supplierName}” wasn’t matched to your supplier list; choose the correct supplier.`);
    if (matchedSupplier && supplier && matchedSupplier.id !== supplier.id) warnings.push(`The scan suggests “${matchedSupplier.name}”, but “${supplier.name}” is selected. Check the supplier before matching products.`);
    if (!extraction.documentNumber) warnings.push("Document number could not be read.");
    if (!extraction.documentDate) warnings.push("Document date could not be read.");
    if (!extraction.deliveryDate) warnings.push("Delivery date could not be read.");
    if (extraction.subtotal === null) warnings.push(hasAllLineTotals ? "Subtotal was calculated from the line totals; confirm it against the document." : "Subtotal could not be read.");
    if (extraction.vat === null) warnings.push("VAT could not be read.");
    if (extraction.total === null) warnings.push(extraction.subtotal !== null && extraction.vat !== null ? "Total was calculated from the subtotal and VAT; confirm it against the document." : "Total could not be read.");
    if (!extraction.lines.length) warnings.push("No product lines could be read.");
    extraction.lines.forEach((line) => {
      if (line.quantity === null) warnings.push(`Quantity for “${line.description}” could not be read.`);
      if (line.unitCost === null) warnings.push(`Unit cost for “${line.description}” could not be read.`);
      if (line.lineTotal === null) warnings.push(line.quantity !== null && line.unitCost !== null
        ? `Line total for “${line.description}” was calculated; confirm it against the document.`
        : `Line total for “${line.description}” could not be read.`);
    });
  }

  const document: CellarDocument = {
    id: `doc-upload-${seed}-${Math.random().toString(36).slice(2, 7)}`,
    date: extraction?.documentDate ?? (input.manual ? date : ""),
    deliveryDate: extraction?.deliveryDate ?? (input.manual ? date : ""),
    type: input.type,
    supplierId: supplier?.id ?? input.supplierId,
    number: extraction?.documentNumber ?? "",
    siteId: input.siteId,
    accountNumber: supplier?.accountNumber ?? "",
    uploadedBy: "Demo user",
    status: "Uploaded",
    lines,
    subtotal: Number((Math.abs(subtotalValue) * direction).toFixed(2)),
    vat: Number((Math.abs(vatValue) * direction).toFixed(2)),
    total: Number((Math.abs(totalValue) * direction).toFixed(2)),
    comments: [],
    auditTrail: [],
  };

  return {
    id: document.id,
    filename: input.filename,
    document,
    source: extraction ? "scan" : "manual",
    extractedSupplierName: extraction?.supplierName,
    extractionWarnings: warnings,
  };
}
