import type { Product, Supplier } from "@/lib/cellar-data";
import { spiritTypes, type SpiritType } from "@/lib/cellar-spirit-types";

export interface ClassificationChange {
  id: string;
  name: string;
  supplier: string;
  beforeCategory: string;
  beforeType: string;
  category: "Spirits" | "Soft Drinks";
  spiritType?: SpiritType;
}
const normalized = (value: string) => value.trim().normalize("NFKC").toLowerCase().replace(/\s+/g, " ");

/** Quoted CSV with BOM, commas/newlines and escaped quotes; no package or eval. */
export function parseClassificationCsv(text: string): string[][] {
  if (typeof text !== "string" || text.length > 300_000) throw Error("Choose a CSV under 300 KB.");
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
    } else if (ch === ',' && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); if (row.some(value => value.trim())) rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (quoted) throw Error("The CSV contains an unfinished quoted field.");
  row.push(cell); if (row.some(value => value.trim())) rows.push(row);
  if (rows.length > 2001) throw Error("Use at most 2,000 product rows.");
  return rows;
}

export function previewClassifications(text: string, products: Product[], suppliers: Supplier[]) {
  const rows = parseClassificationCsv(text), headers = rows.shift() ?? [];
  const required = ["Product", "Flavour / variation", "Category", "Pack / format", "Container volume (ml)", "Unit", "Supplier", "Spirit type"];
  if (required.some(name => !headers.includes(name)) || new Set(headers).size !== headers.length) throw Error("Use the reviewed classified CSV with Product, Flavour / variation, Category, Pack / format, Container volume (ml), Unit, Supplier and Spirit type columns.");
  const changes: ClassificationChange[] = [], issues: string[] = []; let unchanged = 0, skipped = 0;
  const seen = new Set<string>();
  for (const [index, values] of rows.entries()) {
    const get = (key: string) => values[headers.indexOf(key)]?.trim() ?? "";
    const name = get("Product"), category = get("Category"), subtype = get("Spirit type");
    const syrup = category === "Soft Drinks" && ["grenadine", "peach syrup"].includes(normalized(name));
    if (!subtype && !syrup) { skipped++; continue; }
    const issue = (message: string) => issues.push(`Row ${index + 2} (${name}): ${message}`);
    if (values.length !== headers.length) { issue("incorrect number of columns"); continue; }
    if (!syrup && (category !== "Spirits" || !spiritTypes.includes(subtype as SpiritType))) { issue("invalid spirit classification"); continue; }
    if (syrup && subtype) { issue("a syrup cannot also have a spirit type"); continue; }
    const candidates = products.filter(product => !product.recipeId && normalized(product.name) === normalized(name)
      && normalized(product.flavour ?? "") === normalized(get("Flavour / variation"))
      && normalized(suppliers.find(s => s.id === product.supplierId)?.name ?? "") === normalized(get("Supplier"))
      && (product.category === "Spirits" || syrup && product.category === "Soft Drinks")
      && (get("Container volume (ml)") ? product.containerMl === Number(get("Container volume (ml)")) : normalized(product.pack) === normalized(get("Pack / format")))
      && normalized(product.unit === "case" ? `case of ${product.bottlesPerCase ?? ""}` : product.unit) === normalized(get("Unit")));
    if (candidates.length !== 1) { issue(candidates.length ? "multiple matches; resolve duplicate catalogue entries first" : "no exact name/flavour/supplier/volume/unit match"); continue; }
    const product = candidates[0];
    if (seen.has(product.id)) { issue("duplicate CSV match; each product must occur only once"); continue; } seen.add(product.id);
    if (syrup && product.unit === "litre") { issue("litre/post-mix unit requires manual review; no automatic measure conversion"); continue; }
    const type = syrup ? undefined : subtype as SpiritType;
    if (product.category === category && product.spiritType === type) { unchanged++; continue; }
    changes.push({ id: product.id, name: `${product.name}${product.flavour ? ` · ${product.flavour}` : ""}`, supplier: get("Supplier"), beforeCategory: product.category, beforeType: product.spiritType ?? "Uncategorised", category: syrup ? "Soft Drinks" : "Spirits", ...(type ? { spiritType: type } : {}) });
  }
  return { changes, issues, unchanged, skipped };
}
