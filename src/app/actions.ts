"use server";

import type { DocumentType } from "@/lib/cellar-data";
import type { SupplierDocumentExtraction } from "@/lib/cellar-upload";

const documentTypes: DocumentType[] = ["Delivery note", "Credit note", "Invoice"];
const supportedFileTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
const maxFileSize = 8 * 1024 * 1024;

const extractionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    supplier_name: { type: ["string", "null"] },
    document_number: { type: ["string", "null"] },
    document_date: { type: ["string", "null"] },
    delivery_date: { type: ["string", "null"] },
    subtotal: { type: ["number", "null"] },
    vat: { type: ["number", "null"] },
    total: { type: ["number", "null"] },
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          description: { type: "string" },
          pack: { type: ["string", "null"] },
          quantity: { type: ["number", "null"] },
          unit_cost: { type: ["number", "null"] },
          line_total: { type: ["number", "null"] },
        },
        required: ["description", "pack", "quantity", "unit_cost", "line_total"],
      },
    },
  },
  required: ["supplier_name", "document_number", "document_date", "delivery_date", "subtotal", "vat", "total", "lines"],
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function optionalDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

function parseExtraction(value: unknown): SupplierDocumentExtraction | null {
  if (!isRecord(value) || !Array.isArray(value.lines)) return null;
  const lines = value.lines.flatMap((line): SupplierDocumentExtraction["lines"] => {
    if (!isRecord(line)) return [];
    const description = optionalText(line.description);
    if (!description) return [];
    return [{
      description,
      pack: optionalText(line.pack),
      quantity: optionalNumber(line.quantity),
      unitCost: optionalNumber(line.unit_cost),
      lineTotal: optionalNumber(line.line_total),
    }];
  });
  return {
    supplierName: optionalText(value.supplier_name),
    documentNumber: optionalText(value.document_number),
    documentDate: optionalDate(value.document_date),
    deliveryDate: optionalDate(value.delivery_date),
    subtotal: optionalNumber(value.subtotal),
    vat: optionalNumber(value.vat),
    total: optionalNumber(value.total),
    lines,
  };
}

export async function scanSupplierDocument(formData: FormData): Promise<{ extraction: SupplierDocumentExtraction } | { error: string }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { error: "Document reading isn’t connected yet. You can still enter the paperwork manually." };

  const file = formData.get("file");
  const documentType = formData.get("documentType");
  if (!(file instanceof File) || typeof documentType !== "string" || !documentTypes.includes(documentType as DocumentType)) {
    return { error: "Choose a valid supplier document to scan." };
  }
  if (!supportedFileTypes.includes(file.type)) {
    return { error: "Use a JPEG, PNG, WebP, GIF or PDF file." };
  }
  if (file.size > maxFileSize) {
    return { error: "This file is over 8 MB. Choose a smaller photo or PDF." };
  }

  try {
    const fileData = `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
    const documentContent = file.type === "application/pdf"
      ? { type: "input_file", filename: file.name, file_data: fileData }
      : { type: "input_image", image_url: fileData, detail: "high" };
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-5.4-mini",
        instructions: "Read this supplier document accurately. Do not invent or infer missing values; return null when a field is unclear or absent. Keep each line item separate. Dates must use YYYY-MM-DD. Return amounts as numbers without currency symbols. For credit notes, report values as printed; the app will apply the credit direction.",
        input: [{
          role: "user",
          content: [
            { type: "input_text", text: `This is a ${documentType}. Extract the supplier name, document number, document date, delivery date, subtotal, VAT, total, and every visible product line with description, pack size, quantity, unit cost and line total.` },
            documentContent,
          ],
        }],
        text: {
          format: {
            type: "json_schema",
            name: "supplier_document",
            strict: true,
            schema: extractionSchema,
          },
        },
        max_output_tokens: 4000,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) return { error: "Document reading is busy right now. Please try this scan again shortly." };
      return { error: "CellarBook couldn’t read this document. Check the image is clear, then try again or enter it manually." };
    }

    const responseBody: unknown = await response.json();
    const outputText = isRecord(responseBody) ? responseBody.output_text : null;
    if (typeof outputText !== "string") {
      return { error: "No document details could be read. Try a clearer photo or enter the paperwork manually." };
    }

    const extraction = parseExtraction(JSON.parse(outputText) as unknown);
    if (!extraction) return { error: "No document details could be read. Try a clearer photo or enter the paperwork manually." };
    return { extraction };
  } catch {
    return { error: "CellarBook couldn’t read this document. Try again or enter the paperwork manually." };
  }
}
