"use client";

import { useMemo, useState } from "react";
import { ClipboardPaste, PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { bottledDrinkCategories, inferCaseSize, inferContainerMl, stockCategories, type Product, type Site, type StockCategory, type Supplier } from "@/lib/cellar-data";
import { toast } from "sonner";

interface BulkPasteProductsDialogProps {
  open: boolean;
  suppliers: Supplier[];
  products: Product[];
  sites: Site[];
  showPrices: boolean;
  onOpenChange: (open: boolean) => void;
  onAddProduct: (product: Product) => boolean;
}

interface ParsedRow {
  line: number;
  name: string;
  flavour: string;
  category: string;
  pack: string;
  unit: string;
  par: string;
  cost: string;
}

interface ReviewedRow extends ParsedRow {
  product?: Product;
  issue?: string;
  duplicate?: boolean;
}

const bottleCountCategories: StockCategory[] = [...bottledDrinkCategories, "Spirits", "Wine"];

function splitDelimitedRow(row: string, separator: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < row.length; index += 1) {
    const character = row[index];
    if (character === '"' && row[index + 1] === '"' && quoted) {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === separator && !quoted) {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += character;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function categoryDefaults(category: StockCategory) {
  if (category === "Draught") return { pack: "30L keg", unit: "keg" };
  if (bottleCountCategories.includes(category) || category === "Soft Drinks") return { pack: "24 × 330ml", unit: "case" };
  return { pack: "each", unit: "each" };
}

function parseRows(text: string, defaults: { category: StockCategory; pack: string; unit: string; par: string; cost: string }, showPrices: boolean): ParsedRow[] {
  const lines = text.split(/\r?\n/).map((value, index) => ({ value, line: index + 1 })).filter(({ value }) => value.trim());
  if (!lines.length) return [];
  const separator = lines[0].value.includes("\t") ? "\t" : ",";
  const parsed = lines.map(({ value, line }) => ({ line, cells: splitDelimitedRow(value, separator) }));
  const headerNames = parsed[0].cells.map((value) => value.toLowerCase().replace(/[^a-z/ ]/g, "").trim());
  const hasHeader = headerNames.some((value) => ["product", "product name", "name", "item"].includes(value));
  const headerIndex = (aliases: string[]) => headerNames.findIndex((value) => aliases.includes(value));
  const dataRows = hasHeader ? parsed.slice(1) : parsed;
  const getCell = (cells: string[], aliases: string[], position: number) => {
    const index = hasHeader ? headerIndex(aliases) : position;
    return index >= 0 ? cells[index] ?? "" : "";
  };
  return dataRows.map(({ line, cells }) => ({
    line,
    name: getCell(cells, ["product", "product name", "name", "item"], 0),
    flavour: getCell(cells, ["flavour", "flavor", "variation"], 1),
    category: getCell(cells, ["category", "type"], 2) || defaults.category,
    pack: getCell(cells, ["pack", "pack size", "size"], 3) || defaults.pack,
    unit: getCell(cells, ["unit", "count unit"], 4) || defaults.unit,
    par: getCell(cells, ["par", "target", "par level"], 5) || defaults.par,
    cost: showPrices ? getCell(cells, ["cost", "price", "current cost"], 6) || defaults.cost : "0",
  }));
}

function identity(product: Pick<Product, "name" | "flavour" | "category" | "pack" | "supplierId">) {
  return [product.name, product.flavour ?? "", product.category, product.pack, product.supplierId].map((value) => value.trim().toLowerCase()).join("|");
}

export default function BulkPasteProductsDialog({ open, suppliers, products, sites, showPrices, onOpenChange, onAddProduct }: BulkPasteProductsDialogProps) {
  const [text, setText] = useState("");
  const [defaultCategory, setDefaultCategory] = useState<StockCategory>("Draught");
  const [defaultPack, setDefaultPack] = useState("30L keg");
  const [defaultUnit, setDefaultUnit] = useState("keg");
  const [defaultPar, setDefaultPar] = useState("1");
  const [defaultCost, setDefaultCost] = useState("0");
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? "");

  const reviewedRows = useMemo<ReviewedRow[]>(() => {
    const rows = parseRows(text, { category: defaultCategory, pack: defaultPack, unit: defaultUnit, par: defaultPar, cost: defaultCost }, showPrices);
    const seen = new Set(products.map(identity));
    return rows.map((row) => {
      const category = stockCategories.find((item) => item.toLowerCase() === row.category.trim().toLowerCase());
      const par = Number(row.par);
      const cost = Number(row.cost);
      if (!row.name.trim()) return { ...row, issue: "Add a product name." };
      if (!category) return { ...row, issue: "Choose a category from the catalogue list." };
      if (!row.pack.trim()) return { ...row, issue: "Add a pack size." };
      if (!suppliers.some((supplier) => supplier.id === supplierId && !supplier.archived)) return { ...row, issue: "Choose an active supplier." };
      if (!Number.isFinite(par) || par < 0) return { ...row, issue: "Par must be zero or more." };
      if (!Number.isFinite(cost) || cost < 0) return { ...row, issue: "Cost must be zero or more." };
      const unit = row.unit.trim() || "each";
      const tracksLiquidVolume = bottleCountCategories.includes(category) || (category === "Soft Drinks" && unit !== "litre");
      const containerMl = tracksLiquidVolume ? inferContainerMl(row.pack) : undefined;
      const bottlesPerCase = tracksLiquidVolume && unit === "case" ? inferCaseSize(row.pack) : undefined;
      if (tracksLiquidVolume && (!containerMl || containerMl <= 0)) return { ...row, issue: "Pack size needs a bottle or can volume, such as 24 × 330ml." };
      if (tracksLiquidVolume && unit === "case" && (!bottlesPerCase || ![6, 12, 15, 24].includes(bottlesPerCase))) return { ...row, issue: "Case pack must contain 6, 12, 15 or 24 containers." };
      const product: Product = {
        id: "",
        name: row.name.trim(),
        flavour: row.flavour.trim() || undefined,
        category,
        pack: row.pack.trim(),
        unit,
        bottlesPerCase,
        containerMl,
        par,
        parBySite: {},
        cost: showPrices ? cost : 0,
        supplierId,
        stock: Object.fromEntries(sites.map((site) => [site.id, 0])),
        opening: Object.fromEntries(sites.map((site) => [site.id, 0])),
      };
      const productIdentity = identity(product);
      if (seen.has(productIdentity)) return { ...row, duplicate: true };
      seen.add(productIdentity);
      return { ...row, product };
    });
  }, [text, defaultCategory, defaultPack, defaultUnit, defaultPar, defaultCost, showPrices, suppliers, supplierId, sites, products]);

  const readyRows = reviewedRows.filter((row): row is ReviewedRow & { product: Product } => Boolean(row.product));
  const issueCount = reviewedRows.filter((row) => Boolean(row.issue)).length;
  const duplicateCount = reviewedRows.filter((row) => Boolean(row.duplicate)).length;

  const closeDialog = (nextOpen: boolean) => {
    if (!nextOpen) {
      setText("");
      setDefaultCategory("Draught");
      setDefaultPack("30L keg");
      setDefaultUnit("keg");
      setDefaultPar("1");
      setDefaultCost("0");
      setSupplierId(suppliers[0]?.id ?? "");
    }
    onOpenChange(nextOpen);
  };

  const addProducts = () => {
    if (!readyRows.length || issueCount) return;
    let added = 0;
    for (const row of readyRows) {
      if (!onAddProduct({ ...row.product, id: crypto.randomUUID() })) {
        toast.error(`${added} products were added before an item couldn’t be saved.`);
        return;
      }
      added += 1;
    }
    toast.success(`${added} products added to the catalogue`, { description: duplicateCount ? `${duplicateCount} duplicate ${duplicateCount === 1 ? "row was" : "rows were"} skipped.` : "Ready to match against incoming supplier lines." });
    closeDialog(false);
  };

  const updateCategoryDefault = (value: string | null) => {
    if (!value) return;
    const nextCategory = value as StockCategory;
    const nextDefaults = categoryDefaults(nextCategory);
    setDefaultCategory(nextCategory);
    setDefaultPack(nextDefaults.pack);
    setDefaultUnit(nextDefaults.unit);
  };

  return (
    <Dialog open={open} onOpenChange={closeDialog}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><ClipboardPaste size={14} /> Catalogue</div>
          <DialogTitle className="font-heading text-2xl">Paste products</DialogTitle>
          <DialogDescription>Paste a list of names or spreadsheet rows. Check every line before adding it to the shared catalogue.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-product-supplier">Supplier for this list</Label>
              <Select value={supplierId} onValueChange={(value) => value && setSupplierId(value)}>
                <SelectTrigger id="bulk-product-supplier" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-product-category">Defaults for name-only lists</Label>
              <Select value={defaultCategory} onValueChange={updateCategoryDefault}>
                <SelectTrigger id="bulk-product-category" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{stockCategories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-product-pack">Default pack size</Label>
              <Input id="bulk-product-pack" value={defaultPack} onChange={(event) => setDefaultPack(event.target.value)} placeholder="e.g. 24 × 330ml" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="bulk-product-unit">Count unit</Label><Input id="bulk-product-unit" value={defaultUnit} onChange={(event) => setDefaultUnit(event.target.value)} placeholder="case, keg, each" /></div>
              <div className="space-y-1.5"><Label htmlFor="bulk-product-par">Default par</Label><Input id="bulk-product-par" type="number" min="0" value={defaultPar} onChange={(event) => setDefaultPar(event.target.value)} /></div>
            </div>
            {showPrices && <div className="space-y-1.5"><Label htmlFor="bulk-product-cost">Default cost (£)</Label><Input id="bulk-product-cost" type="number" min="0" step="0.01" value={defaultCost} onChange={(event) => setDefaultCost(event.target.value)} /></div>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bulk-product-list">Items to paste</Label>
            <Textarea id="bulk-product-list" value={text} onChange={(event) => setText(event.target.value)} placeholder={'One name per line\n\nOr paste spreadsheet rows with these columns:\nProduct, Flavour, Category, Pack, Unit, Par' + (showPrices ? ", Cost" : "")} className="min-h-36 font-mono text-xs leading-5" />
            <p className="text-xs leading-5 text-muted-foreground">For spreadsheet rows, include a header row. Tabs from copied spreadsheets and comma-separated rows are both supported.</p>
          </div>
          {text.trim() && <section aria-live="polite" className="rounded-md border border-border bg-muted/20">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
              <p className="text-sm font-medium">Reviewing {reviewedRows.length} {reviewedRows.length === 1 ? "row" : "rows"}</p>
              <p className="text-xs tabular-nums text-muted-foreground">{readyRows.length} ready · {issueCount} need attention · {duplicateCount} already listed</p>
            </div>
            <ul className="max-h-48 divide-y divide-border overflow-y-auto">
              {reviewedRows.map((row) => <li key={`${row.line}-${row.name}`} className="flex min-w-0 items-start justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{row.name || `Row ${row.line}`}{row.flavour.trim() ? <span className="font-normal text-muted-foreground"> · {row.flavour.trim()}</span> : null}</p>
                  <p className="truncate text-xs text-muted-foreground">{row.category} · {row.pack || "No pack size"} · {row.unit || defaultUnit}</p>
                </div>
                <span className={row.issue ? "shrink-0 text-xs text-destructive" : row.duplicate ? "shrink-0 text-xs text-muted-foreground" : "shrink-0 text-xs text-primary"}>{row.issue ?? (row.duplicate ? "Already listed" : "Ready")}</span>
              </li>)}
            </ul>
          </section>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => closeDialog(false)}>Cancel</Button>
          <Button className="gap-2" onClick={addProducts} disabled={!readyRows.length || issueCount > 0}><PackagePlus size={15} /> Add {readyRows.length} {readyRows.length === 1 ? "product" : "products"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
