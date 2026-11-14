"use client";

import { formatQuantity } from "@/lib/cellar-utils";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, ClipboardPaste, Copy, Download, PackagePlus, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import BulkPasteProductsDialog from "@/components/cellar-book/BulkPasteProductsDialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { bottledDrinkCategories, inferCaseSize, inferContainerMl, parForSite, postMixDilutionFactor, productLabel, productUnitLabel, stockCategories, type Product, type StockCategory } from "@/lib/cellar-data";
import { downloadCsv, money, siteName as getSiteName, supplierName as getSupplierName } from "@/lib/cellar-utils";
import { draughtSizeTemplate, hasDraughtSize } from "@/lib/cellar-draught-sizes";
import { containerPackaging } from "@/lib/cellar-packaging";
import { toast } from "sonner";

const categories = stockCategories;
const draughtPackSizes = ["30L keg", "50L keg", "11 gallon keg", "9 gallon cask", "18 gallon cask"];
const bottleCountCategories: StockCategory[] = [...bottledDrinkCategories, "Spirits", "Wine"];

function usesContainerDetails(category: StockCategory, unit: string) {
  return bottleCountCategories.includes(category) || (category === "Soft Drinks" && unit !== "litre");
}

function productContainerDetails(product: Product) {
  if (!usesContainerDetails(product.category, product.unit)) return null;
  const volume = product.containerMl ?? inferContainerMl(product.pack);
  if (!volume) return null;
  const containersPerCase = product.bottlesPerCase ?? inferCaseSize(product.pack);
  return {
    volume: `${volume} ml per container`,
    case: containersPerCase ? `${containersPerCase} containers per case` : `per ${productUnitLabel(product)}`,
  };
}

function productPackagingSummary(product: Product) {
  const details = productContainerDetails(product);
  if (details) return `${details.volume} · ${details.case}`;
  if (product.postMixWaterParts && product.postMixWaterParts > 0) return `${product.pack} · 1:${product.postMixWaterParts} syrup:water`;
  return product.pack;
}

export default function ProductsView() {
  const { data, siteId, role, canDo, addProduct, updateProduct, setProductArchived, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => getSiteName(id, sites);
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [pubFilter, setPubFilter] = useState(siteId === "group" ? "all" : siteId);
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [bulkPasteOpen, setBulkPasteOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [copyingProduct, setCopyingProduct] = useState(false);
  const [sizeSource, setSizeSource] = useState<string | null>(null);
  const [productToArchive, setProductToArchive] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: "", flavour: "", category: "Draught" as StockCategory, pack: "", unit: "case", caseSize: "", containerMl: "", postMixWaterParts: "", par: "1", sitePars: {} as Record<string, string>, cost: "0", supplierId: "" });
  const showPrices = canDo("view-prices");
  const canEdit = canDo("manage-products");
  const activeSiteIds = useMemo(() => siteId !== "group"
    ? allowedSiteIds.includes(siteId) ? [siteId] : []
    : pubFilter === "all"
    ? allowedSiteIds
    : allowedSiteIds.includes(pubFilter)
      ? [pubFilter]
      : siteId === "group" ? allowedSiteIds : [siteId], [allowedSiteIds, pubFilter, siteId]);
  // Page filtering is not an edit permission. The form uses the same eligible
  // suppliers for its dropdown and validation, within the selected pub view.
  const suppliers = useMemo(() => data.suppliers.filter((supplier) => !supplier.archived && ((role === "Group Admin" && siteId === "group") || supplier.sites.some((id) => activeSiteIds.includes(id)))), [data.suppliers, activeSiteIds, role, siteId]);
  const activeProducts = useMemo(() => data.products.filter((product) => {
    if (product.archived) return false;
    if (product.recipeId) return true;
    const supplier = data.suppliers.find((item) => item.id === product.supplierId);
    return (role === "Group Admin" && !supplier) || Boolean(supplier?.sites.some((id) => activeSiteIds.includes(id)));
  }), [data.products, data.suppliers, activeSiteIds, role]);
  const archivedProducts = useMemo(() => data.products.filter((product) => {
    if (!product.archived || product.recipeId) return false;
    const supplier = data.suppliers.find((item) => item.id === product.supplierId);
    return (role === "Group Admin" && !supplier) || Boolean(supplier?.sites.some((id) => activeSiteIds.includes(id)));
  }), [data.products, data.suppliers, activeSiteIds, role]);
  const products = useMemo(() => activeProducts.filter((product) => (category === "all" || product.category === category) && (supplierFilter === "all" || product.supplierId === supplierFilter) && `${productLabel(product)} ${product.pack} ${product.category}`.toLowerCase().includes(query.trim().toLowerCase())), [activeProducts, category, supplierFilter, query]);
  const formFromProduct = (product: Product) => ({
    name: product.name,
    flavour: product.flavour ?? "",
    category: product.category,
    pack: product.pack,
    unit: product.category === "Soft Drinks" && !["case", "litre"].includes(product.unit) ? "case" : product.unit,
    caseSize: String(product.bottlesPerCase ?? inferCaseSize(product.pack) ?? product.pack.match(/^(\d+)\s*[×x]/i)?.[1] ?? ""),
    containerMl: String(product.containerMl ?? (usesContainerDetails(product.category, product.unit) ? inferContainerMl(product.pack) : undefined) ?? ""),
    postMixWaterParts: product.postMixWaterParts === undefined ? "" : String(product.postMixWaterParts),
    par: String(product.par),
    sitePars: Object.fromEntries(sites.map((site) => [site.id, product.parBySite?.[site.id] === undefined ? "" : String(product.parBySite[site.id])])),
    cost: String(product.cost),
    supplierId: product.supplierId,
  });

  const archiveProduct = () => {
    if (!productToArchive) return;
    if (setProductArchived(productToArchive.id, true)) toast.success(`${productLabel(productToArchive)} removed from active products.`, { description: "Past counts, paperwork and reports are unchanged." });
    else toast.error("Couldn’t remove this product.");
    setProductToArchive(null);
  };

  const restoreProduct = (product: Product) => {
    if (setProductArchived(product.id, false)) toast.success(`${productLabel(product)} restored to active products.`);
    else toast.error("Couldn’t restore this product.");
  };

  const openNew = () => {
    setSizeSource(null);
    if (!suppliers.length) {
      toast.error("Add a supplier first", { description: "Products need an active supplier so paperwork can be matched correctly." });
      return;
    }
    setEditingProduct(null);
    setCopyingProduct(false);
    setForm({ name: "", flavour: "", category: "Draught", pack: "", unit: "case", caseSize: "", containerMl: "", postMixWaterParts: "", par: "1", sitePars: {}, cost: "0", supplierId: suppliers[0].id });
    setProductDialogOpen(true);
  };

  const openEdit = (product: Product) => {
    setSizeSource(null);
    setCopyingProduct(false);
    setEditingProduct(product);
    setForm(formFromProduct(product));
    setProductDialogOpen(true);
  };

  const openCopy = (product: Product) => {
    setSizeSource(null);
    setEditingProduct(null);
    setCopyingProduct(true);
    setForm({ ...formFromProduct(product), ...(product.category === "Spirits" ? { unit: "each", caseSize: "", ...(product.unit === "case" ? { cost: "0", par: "1", sitePars: {} } : {}) } : {}) });
    setProductDialogOpen(true);
  };

  const openSize = (product: Product) => {
    setEditingProduct(null);
    setCopyingProduct(false);
    setSizeSource(productLabel(product));
    setForm({ ...formFromProduct(draughtSizeTemplate(product)), cost: "" });
    setProductDialogOpen(true);
  };

  const saveProduct = () => {
    if (!form.name.trim()) { toast.error("Enter a product name"); return; }
    if (!suppliers.some((supplier) => supplier.id === form.supplierId)) { toast.error("Choose an available supplier", { description: "Choose an active supplier serving one of your assigned pubs. Ask an admin to update supplier assignments if it is missing." }); return; }
    if (form.category === "Draught" && hasDraughtSize(data.products, form, editingProduct?.id)) {
      toast.error("This draught size already exists", { description: "Edit or restore the existing size instead of creating duplicate stock." });
      return;
    }
    if (sizeSource && !form.cost.trim()) { toast.error("Enter the cost for this size", { description: "Use the cost of one keg or cask of the new size." }); return; }
    const hasInvalidSitePar = Object.values(form.sitePars).some((value) => value.trim() !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0));
    const tracksLiquidVolume = usesContainerDetails(form.category, form.unit);
    const isPostMix = form.category === "Soft Drinks" && form.unit === "litre";
    const invalidContainer = tracksLiquidVolume && (!Number.isFinite(Number(form.containerMl)) || Number(form.containerMl) <= 0);
    if (!tracksLiquidVolume && form.unit === "case" && (!Number.isInteger(Number(form.caseSize)) || Number(form.caseSize) < 1)) { toast.error("Enter the number of individual items per case"); return; }
    const packaging = tracksLiquidVolume ? containerPackaging(form.unit, form.containerMl, form.caseSize) : null;
    if (packaging && "error" in packaging) {
      toast.error("Check packaging", { description: packaging.error });
      return;
    }
    const invalidPostMixRatio = isPostMix && form.postMixWaterParts.trim() !== "" && (!Number.isFinite(Number(form.postMixWaterParts)) || Number(form.postMixWaterParts) <= 0);
    if (!form.name.trim() || (!tracksLiquidVolume && !form.pack.trim()) || !suppliers.some((supplier) => supplier.id === form.supplierId) || invalidContainer || invalidPostMixRatio || !Number.isFinite(Number(form.par)) || Number(form.par) < 0 || !Number.isFinite(Number(form.cost)) || Number(form.cost) < 0 || hasInvalidSitePar) {
      toast.error("Complete the product details", { description: "Choose a supplier and add a name, valid packaging details, and a valid par level before saving." });
      return;
    }
    const { sitePars, caseSize: _caseSize, containerMl: _containerMl, postMixWaterParts, ...productFields } = form;
    if (editingProduct && (editingProduct.unit === "case") !== (form.unit === "case")) {
      toast.error("Keep the existing stock unit", { description: "Copy this product to change between cases and each. Existing balances and historical costs cannot be reinterpreted in a different unit." });
      return;
    }
    void _caseSize;
    void _containerMl;
    const flavour = form.flavour.trim() || undefined;
    const parBySite = Object.fromEntries(Object.entries(sitePars).flatMap(([id, value]) => value.trim() === "" ? [] : [[id, Number(value)]]));
    const packDetails = packaging && !("error" in packaging) ? { bottlesPerCase: packaging.bottlesPerCase, containerMl: packaging.containerMl } : form.unit === "case" ? { bottlesPerCase: Number(form.caseSize) } : { bottlesPerCase: undefined };
    const mixDetails = isPostMix && postMixWaterParts.trim() !== ""
      ? { postMixWaterParts: Number(postMixWaterParts) }
      : { postMixWaterParts: undefined };
    const pack = packaging && !("error" in packaging) ? packaging.pack : form.pack.trim();
    if (editingProduct) {
      if (!updateProduct({ ...editingProduct, ...productFields, ...packDetails, ...mixDetails, name: form.name.trim(), flavour, pack, par: Number(form.par), parBySite, cost: Number(form.cost) })) {
        toast.error("Product changes weren’t saved", { description: "Check your Manage products permission and the selected supplier." });
        return;
      }
      toast.success("Product change queued", { description: "Wait for Saved at the top before leaving this page." });
    } else {
      const id = crypto.randomUUID();
      const stock = Object.fromEntries(sites.map((site) => [site.id, 0]));
      if (!addProduct({ id, ...productFields, ...packDetails, ...mixDetails, name: form.name.trim(), flavour, pack, par: Number(form.par), parBySite, cost: Number(form.cost), stock, opening: { ...stock } })) {
        toast.error("Product wasn’t added", { description: "Check the supplier and your catalogue access, then try again." });
        return;
      }
      toast.success(copyingProduct ? "Product copied to the catalogue" : "Product queued for saving", { description: copyingProduct ? "The new item starts with zero stock and keeps its own flavour, container details and cost." : "It’s ready to match against incoming supplier lines." });
    }
    setProductDialogOpen(false);
    setCopyingProduct(false);
  };

  const parLabel = (product: Product) => {
    const values = activeSiteIds.map((id) => parForSite(product, id));
    return values.length > 0 && values.every((value) => value === values[0]) ? String(values[0]) : values.length > 0 ? "Varies" : String(product.par);
  };
  const exportProducts = () => {
    const headers: (string | number)[] = ["Product", "Flavour / variation", "Category", "Pack / format", "Container volume (ml)", "Containers per case", "Unit", "Default par", "Post-mix ratio (syrup:water)", ...(showPrices ? ["Current cost", "Poured cost per litre"] : []), ...activeSiteIds.flatMap((id) => [`${siteName(id)} stock`, `${siteName(id)} par`]), "Supplier"];
    const rows = products.map((product) => {
      const details = productContainerDetails(product);
      const hasPostMixRatio = product.category === "Soft Drinks" && product.unit === "litre" && product.postMixWaterParts !== undefined;
      const row: (string | number)[] = [product.name, product.flavour ?? "", product.category, details ? "" : product.pack, details ? product.containerMl ?? inferContainerMl(product.pack) ?? "" : "", details ? product.bottlesPerCase ?? inferCaseSize(product.pack) ?? "" : "", productUnitLabel(product), product.recipeId ? "" : product.par, hasPostMixRatio ? `1:${product.postMixWaterParts}` : "", ...(showPrices ? [product.cost.toFixed(2), hasPostMixRatio ? (product.cost / postMixDilutionFactor(product)).toFixed(2) : ""] : [])];
      activeSiteIds.forEach((id) => row.push(...(product.recipeId ? ["", ""] : [product.stock[id] ?? 0, parForSite(product, id)])));
      row.push(supplierName(product.supplierId));
      return row;
    });
    downloadCsv("cellarbook-products.csv", [headers, ...rows]);
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Product catalogue</p>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">Filter stock items by pub; each pub sees products from its assigned suppliers.</p>
          {canEdit && !suppliers.length && <p className="mt-2 text-xs text-warning">Add an active supplier before adding products.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-9 gap-2" onClick={exportProducts}><Download size={15} /> Export CSV</Button>
          {canEdit && suppliers.length > 0 && <Button variant="outline" className="h-9 gap-2" onClick={() => setBulkPasteOpen(true)}><ClipboardPaste size={15} /> Paste items</Button>}
          {canEdit && !suppliers.length && <Button nativeButton={false} render={<Link href="/suppliers" />} className="h-9 gap-2"><Plus size={15} /> Add supplier</Button>}
          {canEdit && suppliers.length > 0 && <Button className="h-9 gap-2" onClick={openNew}><PackagePlus size={15} /> Add product</Button>}
        </div>
      </section>

      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Stock catalogue</p>
            <h3 className="mt-1 font-heading text-[22px]">{products.length} products</h3>
          </div>
          <div className={`grid gap-2 ${allowedSiteIds.length > 1 ? "sm:grid-cols-2 2xl:grid-cols-[minmax(190px,1fr)_150px_150px_170px]" : "sm:grid-cols-2 xl:grid-cols-[minmax(190px,1fr)_150px_170px]"}`}>
            <div className="relative">
              <Search size={14} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search products" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products…" className="h-9 pl-9" />
            </div>
            {allowedSiteIds.length > 1 && <Select value={pubFilter} onValueChange={(value) => { setPubFilter(value ?? "all"); setSupplierFilter("all"); }}>
              <SelectTrigger aria-label="Filter products by pub" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All pubs</SelectItem>{sites.filter((site) => allowedSiteIds.includes(site.id)).map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent>
            </Select>}
            <Select value={category} onValueChange={(value) => setCategory(value ?? "all")}>
              <SelectTrigger aria-label="Filter product category" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={supplierFilter} onValueChange={(value) => setSupplierFilter(value ?? "all")}>
              <SelectTrigger aria-label="Filter product supplier" className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">All suppliers</SelectItem>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow className="bg-muted/45 hover:bg-muted/45">
                <TableHead className="pl-5">Product</TableHead><TableHead>Category</TableHead><TableHead>Container / case</TableHead><TableHead className="text-right">Par</TableHead>
                {showPrices && <TableHead className="text-right">Current cost</TableHead>}
                {activeSiteIds.map((id) => <TableHead key={id} className="text-right">{sites.find((site) => site.id === id)?.town}</TableHead>)}
                <TableHead>Supplier</TableHead>{canEdit && <TableHead className="w-10" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell className="max-w-[220px] pl-5"><span className="block truncate font-semibold">{productLabel(product)}</span><span className="block truncate text-[10px] text-muted-foreground">{product.recipeId ? "Cocktail recipe · wastage tracking" : product.category}</span></TableCell>
                  <TableCell>{product.category}</TableCell>
                  <TableCell><span className="block text-xs">{productContainerDetails(product)?.volume ?? product.pack}</span><span className="text-[10px] text-muted-foreground">{productContainerDetails(product)?.case ?? `per ${productUnitLabel(product)}`}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{product.recipeId ? "—" : parLabel(product)}</TableCell>
                  {showPrices && <TableCell className="text-right font-semibold tabular-nums">{product.postMixWaterParts ? <span className="block">{money(product.cost)} / L syrup<span className="block text-[10px] font-normal text-muted-foreground">{money(product.cost / postMixDilutionFactor(product))} / L poured</span></span> : money(product.cost)}</TableCell>}
                  {activeSiteIds.map((id) => <TableCell key={id} className={`text-right font-semibold tabular-nums ${!product.recipeId && (product.stock[id] ?? 0) < parForSite(product, id) ? "text-warning" : ""}`}>{product.recipeId ? "—" : product.stock[id] ?? 0}</TableCell>)}
                  <TableCell className="max-w-[150px] truncate text-xs">{supplierName(product.supplierId)}</TableCell>
                  {canEdit && <TableCell>{!product.recipeId && <div className="flex items-center"><Button variant="ghost" size="icon-xs" aria-label={`Edit ${productLabel(product)}`} onClick={() => openEdit(product)}><Pencil size={14} /></Button>{product.category === "Draught" && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" aria-label={`Add another size of ${productLabel(product)}`} onClick={() => openSize(product)}>Add size</Button>}<Button variant="ghost" size="icon-xs" aria-label={`Copy ${productLabel(product)}`} onClick={() => openCopy(product)}><Copy size={14} /></Button><Button variant="ghost" size="icon-xs" aria-label={`Remove ${productLabel(product)}`} onClick={() => setProductToArchive(product)}><Archive size={14} /></Button></div>}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-border md:hidden">
          {products.map((product) => (
            <article key={product.id} className="flex min-w-0 items-start gap-3 p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><PackagePlus size={16} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{productLabel(product)}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{product.category} · {productPackagingSummary(product)}</p></div>
                  {canEdit && !product.recipeId && <div className="flex shrink-0 flex-wrap items-center gap-1"><Button variant="ghost" size="icon-xs" aria-label={`Edit ${productLabel(product)}`} onClick={() => openEdit(product)}><Pencil size={14} /></Button>{product.category === "Draught" && <Button variant="outline" size="sm" className="h-7 px-2 text-xs" aria-label={`Add another size of ${productLabel(product)}`} onClick={() => openSize(product)}>Add size</Button>}<Button variant="ghost" size="icon-xs" aria-label={`Copy ${productLabel(product)}`} onClick={() => openCopy(product)}><Copy size={14} /></Button><Button variant="ghost" size="icon-xs" aria-label={`Remove ${productLabel(product)}`} onClick={() => setProductToArchive(product)}><Archive size={14} /></Button></div>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!product.recipeId && activeSiteIds.map((id) => <span key={id} className="rounded-sm bg-muted/55 px-2 py-1 text-[10px] text-muted-foreground">{sites.find((site) => site.id === id)?.town}: <strong className={`text-foreground tabular-nums ${(product.stock[id] ?? 0) < parForSite(product, id) ? "text-warning" : ""}`}>{formatQuantity(product.stock[id] ?? 0)}</strong><span> / {formatQuantity(parForSite(product, id))} par</span></span>)}
                  {product.recipeId && <span className="rounded-sm bg-muted/55 px-2 py-1 text-[10px] text-muted-foreground">Available in wastage records · edited with its recipe</span>}
                  {showPrices && <span className="rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground">{product.postMixWaterParts ? `${money(product.cost / postMixDilutionFactor(product))} / L poured` : `${money(product.cost)} / ${productUnitLabel(product)}`}</span>}
                </div>
                <p className="mt-2 truncate text-[10px] text-muted-foreground">{product.recipeId ? "House-made recipe" : `Supplier · ${supplierName(product.supplierId)}`}</p>
              </div>
            </article>
          ))}
        </div>
        {products.length === 0 && <div className="grid min-h-56 place-items-center px-5 text-center"><div><p className="font-heading text-2xl">No products found</p><p className="mt-1 text-sm text-muted-foreground">Change your search or clear a filter.</p></div></div>}
        <div className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">{siteId === "group" ? `${activeSiteIds.length} assigned pub sites` : siteName(siteId)} · low stock highlights when on hand falls below par</div>
      </section>

      {canEdit && archivedProducts.length > 0 && <section className="rounded-md border border-border bg-muted/20 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Retired products</p><h3 className="mt-1 font-heading text-xl">History kept</h3><p className="mt-1 max-w-[64ch] text-xs leading-5 text-muted-foreground">These products are hidden from new stock entries. Existing counts, paperwork and reports still use their saved details.</p></div><span className="rounded-sm bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">{archivedProducts.length}</span></div><div className="mt-3 divide-y divide-border rounded-md border border-border bg-card">{archivedProducts.map((product) => <div key={product.id} className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5"><span className="min-w-0"><span className="block truncate text-xs font-semibold">{productLabel(product)}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{product.category} · {productPackagingSummary(product)}</span></span><Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => restoreProduct(product)}><ArchiveRestore size={14} /> Restore</Button></div>)}</div></section>}

      <BulkPasteProductsDialog open={bulkPasteOpen} suppliers={suppliers} products={activeProducts.filter((product) => !product.recipeId)} sites={sites} showPrices={showPrices} onOpenChange={setBulkPasteOpen} onAddProduct={addProduct} />
      <Dialog open={productDialogOpen} onOpenChange={setProductDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><PackagePlus size={14} /> Catalogue</div>
            <DialogTitle className="font-heading text-2xl">{sizeSource ? "Add another draught size" : editingProduct ? "Edit product" : copyingProduct ? "Copy product" : "Add a product"}</DialogTitle>
            <DialogDescription>{sizeSource ? `Based on ${sizeSource}. Choose the second keg/cask size and enter its own cost and par. It starts at zero stock; the original size is unchanged.` : copyingProduct ? "Change the flavour or product details, then save this as a separate stock item." : "Set container volume, containers per case, and par so everyone counts the same units."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="product-name">Product name</Label><Input id="product-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. House pale ale" /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="product-flavour">Flavour or variation <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="product-flavour" value={form.flavour} onChange={(event) => setForm({ ...form, flavour: event.target.value })} placeholder="e.g. Berry, Lime, Alcohol-free" maxLength={80} /><p className="text-xs leading-5 text-muted-foreground">Add the same product again with another flavour to count each one separately.</p></div>
            <div className="space-y-1.5">
              <Label htmlFor="product-category">Category</Label>
              <Select disabled={Boolean(sizeSource)} value={form.category} onValueChange={(value) => {
                if (!value) return;
                const nextCategory = value as StockCategory;
                setForm((current) => ({
                  ...current,
                  category: nextCategory,
                  unit: nextCategory === "Spirits"
                    ? "each"
                    : bottleCountCategories.includes(nextCategory) && nextCategory !== current.category
                    ? "case"
                    : nextCategory === "Soft Drinks" && current.category !== "Soft Drinks"
                      ? "case"
                      : current.unit,
                }));
              }}>
                <SelectTrigger id="product-category" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {!usesContainerDetails(form.category, form.unit) && <div className="space-y-1.5">
              <Label htmlFor="product-pack">Pack / format</Label>
              {form.category === "Draught" ? (
                <>
                  <Select value={draughtPackSizes.includes(form.pack) ? form.pack : "custom"} onValueChange={(value) => {
                    if (value === "custom") setForm({ ...form, pack: "" });
                    else if (value) setForm({ ...form, pack: value, unit: value.includes("cask") ? "cask" : "keg" });
                  }}>
                    <SelectTrigger id="product-pack" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>{draughtPackSizes.map((size) => <SelectItem key={size} value={size}>{size}</SelectItem>)}<SelectItem value="custom">Other size…</SelectItem></SelectContent>
                  </Select>
                  {!draughtPackSizes.includes(form.pack) && <Input aria-label="Custom draught pack size" value={form.pack} onChange={(event) => setForm({ ...form, pack: event.target.value })} placeholder="Enter another pack size" />}
                </>
              ) : (
                <Input id="product-pack" value={form.pack} onChange={(event) => setForm({ ...form, pack: event.target.value })} placeholder="e.g. 10L bag-in-box" />
              )}
            </div>}
            <div className="space-y-1.5">
              <Label htmlFor="product-unit">Stock count unit</Label>
              {bottleCountCategories.includes(form.category) ? (
                <>
                  <Select value={form.unit === "case" ? "case" : "each"} onValueChange={(value) => value && setForm((current) => ({ ...current, unit: value }))}>
                    <SelectTrigger id="product-unit" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="each">Each · one bottle or can</SelectItem>{(form.category !== "Spirits" || (editingProduct?.unit === "case" && !copyingProduct)) && <SelectItem value="case">{form.category === "Spirits" ? "Case · existing stock unit" : "Case"}</SelectItem>}</SelectContent>
                  </Select>
                </>
              ) : form.category === "Soft Drinks" ? (
                <>
                  <Select value={form.unit === "litre" ? "litre" : "case"} onValueChange={(value) => value && setForm((current) => ({ ...current, unit: value }))}>
                    <SelectTrigger id="product-unit" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="case">Cases · packaged drinks</SelectItem><SelectItem value="litre">Litres · post-mix</SelectItem></SelectContent>
                  </Select>
                  <p className="text-xs leading-5 text-muted-foreground">Use cases for packaged drinks and litres for post-mix.</p>
                </>
              ) : (
                <Input id="product-unit" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })} placeholder="case, keg, bottle…" />
              )}
            </div>
            {!usesContainerDetails(form.category, form.unit) && form.unit === "case" && <div className="space-y-1.5"><Label htmlFor="product-item-case-size">Individual items per case</Label><Input id="product-item-case-size" type="number" min="1" step="1" value={form.caseSize} onChange={(event) => setForm({ ...form, caseSize: event.target.value })} placeholder="e.g. 48" /><p className="text-xs text-muted-foreground">Needed to record one item of wastage without deducting a whole case.</p></div>}
            {usesContainerDetails(form.category, form.unit) && <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="product-container-volume">Bottle / container volume (ml)</Label><Input id="product-container-volume" type="number" min="1" step="1" value={form.containerMl} onChange={(event) => setForm({ ...form, containerMl: event.target.value })} placeholder="e.g. 330" /><p className="text-xs leading-5 text-muted-foreground">Volume of one bottle or container.</p></div>{form.unit === "case" && <div className="space-y-1.5"><Label htmlFor="product-case-size">Case size · number of containers</Label><Input id="product-case-size" type="number" min="1" step="1" inputMode="numeric" value={form.caseSize} onChange={(event) => setForm((current) => ({ ...current, caseSize: event.target.value }))} placeholder="e.g. 6, 12 or 24" /><p className="text-xs leading-5 text-muted-foreground">Enter containers in one case, then the ml of each container.</p></div>}</div>}
            {form.category === "Soft Drinks" && form.unit === "litre" && <div className="space-y-2 rounded-sm border border-border bg-muted/25 p-3 sm:col-span-2"><div className="space-y-1.5"><Label htmlFor="product-postmix-ratio">Water parts per 1 part syrup</Label><Input id="product-postmix-ratio" type="number" min="0.1" step="0.1" value={form.postMixWaterParts} onChange={(event) => setForm({ ...form, postMixWaterParts: event.target.value })} placeholder="e.g. 5" /><p className="text-xs leading-5 text-muted-foreground">Enter 5 for a 1:5 syrup-to-water mix. One litre of syrup then makes 6 litres poured.</p></div>{Number(form.postMixWaterParts) > 0 && Number(form.cost) >= 0 && <p className="text-sm font-medium text-primary">Poured drink cost · {money(Number(form.cost) / (1 + Number(form.postMixWaterParts)))} per litre</p>}</div>}
            <div className="space-y-1.5"><Label htmlFor="product-par">Default par level</Label><Input id="product-par" type="number" min="0" step="1" value={form.par} onChange={(event) => setForm({ ...form, par: event.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><div><p className="text-sm font-medium">Par by pub</p><p className="text-xs leading-5 text-muted-foreground">Set each target in {form.unit}. Leave a field blank to use the default par.</p></div><div className="grid gap-2 sm:grid-cols-2">{sites.map((site) => <div key={site.id} className="flex items-center justify-between gap-3 rounded-sm border border-border bg-muted/20 px-3 py-2"><Label htmlFor={`product-par-${site.id}`} className="min-w-0 truncate text-xs">{site.name}</Label><Input id={`product-par-${site.id}`} type="number" min="0" step="1" inputMode="numeric" aria-label={`${site.name} par level`} placeholder={`Default · ${form.par}`} value={form.sitePars[site.id] ?? ""} onChange={(event) => setForm((current) => ({ ...current, sitePars: { ...current.sitePars, [site.id]: event.target.value } }))} className="h-8 w-24 shrink-0 text-right tabular-nums" /></div>)}</div></div>
            {showPrices && <div className="space-y-1.5"><Label htmlFor="product-cost">{form.category === "Soft Drinks" && form.unit === "litre" ? "Cost (£ per litre of syrup)" : form.category === "Draught" ? `Cost (£ per ${form.unit})` : form.unit === "case" ? "Cost (£ per case)" : usesContainerDetails(form.category, form.unit) ? "Cost (£ per bottle / each)" : "Current cost (£)"}</Label><Input id="product-cost" type="number" min="0" step="0.01" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></div>}
            <div className="space-y-1.5"><Label htmlFor="product-supplier">Supplier</Label><Select value={form.supplierId} onValueChange={(value) => value && setForm({ ...form, supplierId: value })}><SelectTrigger id="product-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setProductDialogOpen(false)}>Cancel</Button><Button className="gap-2" onClick={saveProduct} disabled={!suppliers.length}>{copyingProduct ? <Copy size={15} /> : <Plus size={15} />}{sizeSource ? "Save new size" : editingProduct ? "Save changes" : copyingProduct ? "Add copy" : "Save product"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(productToArchive)} onOpenChange={(open) => { if (!open) setProductToArchive(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove {productToArchive ? productLabel(productToArchive) : "this product"} from active products?</AlertDialogTitle><AlertDialogDescription>This hides the product from new stock entries and draught setup. Existing counts, supplier paperwork, stock history and reports stay unchanged. You can restore the product later.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep product</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={archiveProduct}>Remove product</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
