import type { CellarDocument, DocumentLine, DocumentType, Product, Supplier, UploadReviewDraft } from "@/lib/cellar-data";

const supplierProducts: Record<string, string[]> = {
  "greene-king": ["moretti", "guinness", "landlord"],
  carlsberg: ["moretti", "coke", "tonic"],
  "matthew-clark": ["smirnoff", "hendricks", "rioja"],
  booker: ["crisps", "coke", "napkins"],
  brakes: ["chips", "crisps"],
  paynes: ["milk"],
};

const supplierPrefixes: Record<string, string> = {
  "greene-king": "GK",
  carlsberg: "CB",
  "matthew-clark": "MC",
  booker: "BK",
  brakes: "BR",
  paynes: "PD",
};

function createSampleLines(supplierId: string, products: Product[], type: DocumentType, seed: number): DocumentLine[] {
  const matched = (supplierProducts[supplierId] ?? [])
    .map((id) => products.find((product) => product.id === id))
    .filter((product): product is Product => Boolean(product));
  const sampleQuantities = [2, 3, 4];
  const lines: DocumentLine[] = matched.map((product, index) => {
    const quantity = sampleQuantities[(seed + index) % sampleQuantities.length] * (type === "Credit note" ? -1 : 1);
    const lineTotal = Number((quantity * product.cost).toFixed(2));
    return {
      id: `line-${seed}-${index}`,
      description: product.name,
      productId: product.id,
      pack: product.pack,
      quantity,
      unitCost: product.cost,
      lineTotal,
      credit: type === "Credit note",
    };
  });

  if (supplierId === "booker") {
    const quantity = type === "Credit note" ? -1 : 1;
    lines.push({
      id: `line-${seed}-unmatched`,
      description: "Seasonal tonic syrup",
      productId: null,
      pack: "6 × 70cl",
      quantity,
      unitCost: 19.8,
      lineTotal: Number((quantity * 19.8).toFixed(2)),
      credit: type === "Credit note",
    });
  }

  return lines;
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
}

export function createReviewDraft(input: CreateReviewDraftInput): UploadReviewDraft {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const seed = now.getTime() + (input.sequence ?? 0);
  const supplier = input.suppliers.find((item) => item.id === input.supplierId);
  const lines = input.manual ? [] : createSampleLines(input.supplierId, input.products, input.type, seed);
  const subtotal = Number(lines.reduce((sum, line) => sum + line.lineTotal, 0).toFixed(2));
  const vat = Number((subtotal * 0.2).toFixed(2));
  const prefix = supplierPrefixes[input.supplierId] ?? "DOC";
  const reference = `${prefix}-DEMO-${String(seed).slice(-5)}`;
  const document: CellarDocument = {
    id: `doc-upload-${seed}-${Math.random().toString(36).slice(2, 7)}`,
    date,
    deliveryDate: date,
    type: input.type,
    supplierId: input.supplierId,
    number: input.manual ? "" : reference,
    siteId: input.siteId,
    accountNumber: supplier?.accountNumber ?? "",
    uploadedBy: "Demo user",
    status: "Uploaded",
    lines,
    subtotal,
    vat,
    total: Number((subtotal + vat).toFixed(2)),
    comments: [],
    auditTrail: [],
  };

  return { id: document.id, filename: input.filename, document };
}
