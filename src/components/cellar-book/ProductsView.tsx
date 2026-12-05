"use client";

import { spiritTypes, UNCLASSIFIED_SPIRITS, type SpiritType } from "@/lib/cellar-spirit-types";

import ClassificationImport from "@/components/cellar-book/ClassificationImport";
import ProductServingCosts from "@/components/cellar-book/ProductServingCosts";
import { servingCostLines } from "@/lib/cellar-serving-cost";
import SiteParLevels from "@/components/cellar-book/SiteParLevels";

import { pendingCountItems, unlistedItemTotal } from "@/lib/cellar-unlisted-count";
import { productSections, draughtTypes, draughtTypeLabel, productCategoryLabel, type DraughtType } from "@/lib/cellar-draught-types";
import { formatQuantity } from "@/lib/cellar-utils";

import { Fragment, useMemo, useState } from "react";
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
import { toast } from "sonner";
import { newProductSize, normalizedPack, productSizeGroups } from "@/lib/cellar-product-sizes";

const categories = stockCategories;
const draughtPackSizes = ["20L keg", "30L keg", "50L keg", "11 gallon keg", "9 gallon cask", "18 gallon cask"];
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
    case: product.unit === "case" && containersPerCase ? `${containersPerCase} containers per case` : `per ${productUnitLabel(product)}`,
  };
}

function productPackagingSummary(product: Product) {
  const details = productContainerDetails(product);
  if (details) return `${details.volume} · ${details.case}`;
  if (product.postMixWaterParts && product.postMixWaterParts > 0) return `${product.pack} · 1:${product.postMixWaterParts} syrup:water`;
  return product.pack;
}

export default function ProductsView() {
  const { data, siteId, role, canDo, addProduct, resolveCountItem, updateProduct, setProductArchived, allowedSiteIds } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => getSiteName(id, sites);
  const supplierName = (id: string) => getSupplierName(id, data.suppliers);
  const [pendingSource, setPendingSource] = useState<{ countId: string; itemId: string } | null>(null);
  const [sizeSource, setSizeSource] = useState<Product | null>(null);
  const [sizeForm, setSizeForm] = useState({ pack: "50L keg", cost: "", par: "0" });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [pubFilter, setPubFilter] = useState(siteId === "group" ? "all" : siteId);
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [bulkPasteOpen, setBulkPasteOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [copyingProduct, setCopyingProduct] = useState(false);
  const [productToArchive, setProductToArchive] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: "", flavour: "", category: "Draught" as StockCategory, spiritType: "" as SpiritType | "", draughtType: "" as DraughtType | "", pack: "", unit: "case", caseSize: "", containerMl: "", postMixWaterParts: "", par: "1", sitePars: {} as Record<string, string>, cost: "0", supplierId: "" });
  const showPrices = canDo("view-prices");
  const canEdit = canDo("manage-products") && showPrices;
  const canRetire = role === "Group Admin";
  const activeSiteIds = useMemo(() => pubFilter === "all"
    ? allowedSiteIds
    : allowedSiteIds.includes(pubFilter)
      ? [pubFilter]
      : siteId === "group" ? allowedSiteIds : [siteId], [allowedSiteIds, pubFilter, siteId]);
  const suppliers = useMemo(() => data.suppliers.filter((supplier) => !supplier.archived && (supplier.sites.some((id) => activeSiteIds.includes(id)) || (role === "Group Admin" && supplier.sites.length === 0))), [data.suppliers, activeSiteIds, role]);
  const activeProducts = useMemo(() => data.products.filter((product) => {
    if (product.archived) return false;
    if (product.recipeId) return true;
    const supplier = data.suppliers.find((item) => item.id === product.supplierId);
    return !supplier || supplier.sites.some((id) => activeSiteIds.includes(id)) || (role === "Group Admin" && supplier.sites.length === 0);
  }), [data.products, data.suppliers, activeSiteIds, role]);
  const archivedProducts = useMemo(() => data.products.filter((product) => {
    if (!product.archived || product.recipeId) return false;
    const supplier = data.suppliers.find((item) => item.id === product.supplierId);
    return !supplier || supplier.sites.some((id) => activeSiteIds.includes(id)) || (role === "Group Admin" && supplier.sites.length === 0);
  }), [data.products, data.suppliers, activeSiteIds, role]);
  const products = useMemo(() => activeProducts.filter((product) => (category === "all" || product.category === category || productCategoryLabel(product) === category) && (supplierFilter === "all" || product.supplierId === supplierFilter) && `${productLabel(product)} ${product.pack} ${product.category} ${productCategoryLabel(product)}`.toLowerCase().includes(query.trim().toLowerCase())), [activeProducts, category, supplierFilter, query]);
  const catalogueSections = useMemo(() => productSections(products).map((section) => ({ ...section, groups: productSizeGroups(section.products) })), [products]);
  const pendingEntries = data.counts.filter((count) => allowedSiteIds.includes(count.siteId) && activeSiteIds.includes(count.siteId))
    .flatMap((count) => pendingCountItems(count).map((item) => ({ count, item })));
  const productGroups = catalogueSections.flatMap((section) => section.groups);
  const openSize = (source: Product) => {
    setSizeSource(source);
    setSizeForm({ pack: source.unit === "cask" ? "9 gallon cask" : "50L keg", cost: "", par: "0" });
  };
  const saveSize = () => {
    if (!sizeSource) return;
    const pack = sizeForm.pack.trim();
    const cost = Number(sizeForm.cost);
    const par = Number(sizeForm.par);
    if (!pack || !sizeForm.cost.trim() || !sizeForm.par.trim() || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(par) || par < 0) {
      toast.error("Enter a pack size, price and non-negative par level.");
      return;
    }
    const siblings = productSizeGroups(data.products).find((group) => group.products.some((item) => item.id === sizeSource.id))?.products ?? [];
    if (siblings.some((item) => normalizedPack(item.pack) === normalizedPack(pack))) {
      toast.error("This size already exists", { description: "Edit its price, or restore it if it has been retired." });
      return;
    }
    if (!addProduct(newProductSize(sizeSource, pack, cost, par, sites.map((site) => site.id), crypto.randomUUID()))) {
      toast.error("Size wasn’t added", { description: "Check your catalogue access and supplier assignment." });
      return;
    }
    setSizeSource(null);
    toast.success("Size added", { description: "This size has its own price and starts with zero stock. Existing stock is unchanged." });
  };
  const formFromProduct = (product: Product) => ({
    name: product.name,
    flavour: product.flavour ?? "",
    category: product.category,
    spiritType: product.spiritType ?? ("" as const),
    draughtType: product.draughtType ?? ("" as const),
    pack: product.pack,
    unit: product.category === "Soft Drinks" && !["case", "litre"].includes(product.unit) ? "case" : product.unit,
    caseSize: String(product.bottlesPerCase ?? (usesContainerDetails(product.category, product.unit) ? inferCaseSize(product.pack) : undefined) ?? ""),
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
    if (!suppliers.length) {
      toast.error("Add a supplier first", { description: "Products need an active supplier so paperwork can be matched correctly." });
      return;
    }
    setPendingSource(null);
    setEditingProduct(null);
    setCopyingProduct(false);
    setForm({ name: "", flavour: "", category: "Draught", spiritType: "", draughtType: "", pack: "", unit: "case", caseSize: "", containerMl: "", postMixWaterParts: "", par: "1", sitePars: {}, cost: "0", supplierId: suppliers[0].id });
    setProductDialogOpen(true);
  };

  const openPending = (countId: string, itemId: string) => {
    const count = data.counts.find((entry) => entry.id === countId);
    const item = count && pendingCountItems(count).find((entry) => entry.id === itemId);
    const supplier = count && suppliers.find((entry) => entry.sites.includes(count.siteId));
    if (role !== "Group Admin" || !item || !supplier) { toast.error("Add an active supplier assigned to this pub first, then return here."); return; }
    setPendingSource({ countId, itemId }); setEditingProduct(null); setCopyingProduct(false);
    setForm({ name: item.name, flavour: "", category: item.category, spiritType: "", draughtType: "", pack: item.pack, unit: item.unit, caseSize: String(inferCaseSize(item.pack) ?? ""), containerMl: String(inferContainerMl(item.pack) ?? ""), postMixWaterParts: "", par: "0", sitePars: {}, cost: "", supplierId: supplier.id });
    setProductDialogOpen(true);
  };
  const openEdit = (product: Product) => {
    setPendingSource(null);
    setCopyingProduct(false);
    setEditingProduct(product);
    setForm(formFromProduct(product));
    setProductDialogOpen(true);
  };

  const openCopy = (product: Product) => {
    setPendingSource(null);
    setEditingProduct(null);
    setCopyingProduct(true);
    const copied = formFromProduct(product);
    setForm(product.category === "Spirits" && product.unit === "case"
      ? { ...copied, unit: "each", caseSize: "", cost: "0", par: "0", sitePars: {} }
      : copied);
    setProductDialogOpen(true);
  };

  const saveProduct = () => {
    if (pendingSource) {
      const count = data.counts.find((entry) => entry.id === pendingSource.countId);
      const item = count && pendingCountItems(count).find((entry) => entry.id === pendingSource.itemId);
      if (!item || form.unit !== item.unit || form.category !== item.category || !form.cost.trim()
        || !data.suppliers.some((supplier) => supplier.id === form.supplierId && !supplier.archived && supplier.sites.includes(count!.siteId))) {
        toast.error("Choose a supplier serving this pub and enter the cost price. Keep the recorded category and count unit so quantities stay accurate."); return;
      }
    }
    const hasInvalidSitePar = Object.values(form.sitePars).some((value) => value.trim() !== "" && (!Number.isFinite(Number(value)) || Number(value) < 0));
    const tracksLiquidVolume = usesContainerDetails(form.category, form.unit);
    const isPostMix = form.category === "Soft Drinks" && form.unit === "litre";
    const invalidContainer = tracksLiquidVolume && (!Number.isFinite(Number(form.containerMl)) || Number(form.containerMl) <= 0);
    const invalidCaseSize = tracksLiquidVolume && form.unit === "case" && (!Number.isInteger(Number(form.caseSize)) || Number(form.caseSize) <= 0);
    const invalidPostMixRatio = isPostMix && form.postMixWaterParts.trim() !== "" && (!Number.isFinite(Number(form.postMixWaterParts)) || Number(form.postMixWaterParts) <= 0);
    if (!form.name.trim() || (!tracksLiquidVolume && !form.pack.trim()) || !suppliers.some((supplier) => supplier.id === form.supplierId) || invalidContainer || invalidCaseSize || invalidPostMixRatio || !Number.isFinite(Number(form.par)) || Number(form.par) < 0 || !Number.isFinite(Number(form.cost)) || Number(form.cost) < 0 || hasInvalidSitePar) {
      toast.error("Complete the product details", { description: "Choose a supplier and add a name, valid packaging details, and a valid par level before saving." });
      return;
    }
    const { sitePars, caseSize, containerMl, postMixWaterParts, draughtType, spiritType, ...productFields } = form;
    const draughtDetails = { draughtType: form.category === "Draught" && draughtType ? draughtType : undefined, spiritType: form.category === "Spirits" && spiritType ? spiritType : undefined };
    const flavour = form.flavour.trim() || undefined;
    const parBySite = Object.fromEntries(Object.entries(sitePars).flatMap(([id, value]) => value.trim() === "" ? [] : [[id, Number(value)]]));
    const packDetails = tracksLiquidVolume ? {
      bottlesPerCase: form.unit === "case" ? Number(caseSize) : undefined,
      containerMl: Number(containerMl),
    } : {};
    const mixDetails = isPostMix && postMixWaterParts.trim() !== ""
      ? { postMixWaterParts: Number(postMixWaterParts) }
      : { postMixWaterParts: undefined };
    const pack = tracksLiquidVolume ? form.unit === "case" ? `${caseSize} × ${containerMl}ml` : `${containerMl}ml each` : form.pack.trim();
    if (editingProduct) {
      if (!updateProduct({ ...editingProduct, ...productFields, ...packDetails, ...mixDetails, ...draughtDetails, name: form.name.trim(), flavour, pack, par: Number(form.par), parBySite, cost: Number(form.cost) })) {
        toast.error("Product changes weren’t saved", { description: "Enable Manage products and View supplier prices, and choose a supplier serving your assigned pubs." });
        return;
      }
      toast.success("Product details updated");
    } else {
      const id = crypto.randomUUID();
      const stock = Object.fromEntries(sites.map((site) => [site.id, 0]));
      const product = { id, ...productFields, ...packDetails, ...mixDetails, ...draughtDetails, name: form.name.trim(), flavour, pack, par: Number(form.par), parBySite, cost: Number(form.cost), stock, opening: { ...stock } };
      if (!(pendingSource ? resolveCountItem(pendingSource.countId, pendingSource.itemId, product) : addProduct(product))) {
        toast.error("Product wasn’t added", { description: "Check the supplier and your catalogue access, then try again." });
        return;
      }
      toast.success(pendingSource ? "Product set up; original location counts attached to the stocktake" : copyingProduct ? "Product copied to the catalogue" : "Product added to the catalogue", { description: copyingProduct ? "The new item starts with zero stock and keeps its own flavour, container details and cost." : "It’s ready to match against incoming supplier lines." });
    }
    setProductDialogOpen(false);
    setPendingSource(null);
    setCopyingProduct(false);
  };

  const parLabel = (product: Product) => {
    const values = activeSiteIds.map((id) => parForSite(product, id));
    return values.length > 0 && values.every((value) => value === values[0]) ? String(values[0]) : values.length > 0 ? "Varies" : String(product.par);
  };
  const exportStockAndPrices = async () => {
    if (!showPrices) return;
    const selectedSites = sites.filter((site) => allowedSiteIds.includes(site.id) && activeSiteIds.includes(site.id));
    if (!selectedSites.length) { toast.error("Choose an assigned pub before exporting."); return; }
    try {
      const { downloadStockPricePdf } = await import("@/lib/cellar-stock-price-pdf");
      downloadStockPricePdf({ products, sites: selectedSites, suppliers: data.suppliers, showPrices });
    } catch {
      toast.error("The stock and price list couldn’t be downloaded. Please try again.");
    }
  };
  const exportProducts = () => {
    const headers: (string | number)[] = ["Product", "Flavour / variation", "Category", "Pack / format", "Container volume (ml)", "Containers per case", "Unit", "Default par", "Post-mix ratio (syrup:water)", ...(showPrices ? ["Current cost", "Poured cost per litre", "Cost per pint / measure (before wastage)"] : []), ...activeSiteIds.flatMap((id) => [`${siteName(id)} stock`, `${siteName(id)} par`]), "Supplier", "Spirit type"];
    const rows = catalogueSections.flatMap((section) => section.groups.flatMap((group) => group.products)).map((product) => {
      const details = productContainerDetails(product);
      const hasPostMixRatio = product.category === "Soft Drinks" && product.unit === "litre" && product.postMixWaterParts !== undefined;
      const row: (string | number)[] = [product.name, product.flavour ?? "", product.category, details ? "" : product.pack, details ? product.containerMl ?? inferContainerMl(product.pack) ?? "" : "", details ? product.bottlesPerCase ?? inferCaseSize(product.pack) ?? "" : "", productUnitLabel(product), product.recipeId ? "" : product.par, hasPostMixRatio ? `1:${product.postMixWaterParts}` : "", ...(showPrices ? [product.cost.toFixed(2), hasPostMixRatio ? (product.cost / postMixDilutionFactor(product)).toFixed(2) : "", servingCostLines(product).join("; ")] : [])];
      activeSiteIds.forEach((id) => row.push(...(product.recipeId ? ["", ""] : [product.stock[id] ?? 0, parForSite(product, id)])));
      row.push(supplierName(product.supplierId), product.category === "Spirits" ? productCategoryLabel(product) : "");
      return row;
    });
    downloadCsv("cellarbook-products.csv", [headers, ...rows]);
  };

  return (
    <div className="space-y-5">
      <SiteParLevels />
      <ClassificationImport />
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Product catalogue</p>
          <p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">Filter stock items by pub; each pub sees products from its assigned suppliers. Draught sizes share a name, but keep their own price and stock count.</p>
          {canEdit && role !== "Group Admin" && <p className="mt-2 text-xs text-muted-foreground">Names, packaging and costs are shared across the organisation. Other pubs’ stock balances are kept unchanged. Only Group Admins can retire products.</p>}
          {!canEdit && role !== "Group Admin" && <p className="mt-2 text-xs text-muted-foreground">Adding products needs both Manage products and View supplier prices enabled by your Group Admin.</p>}
          {canEdit && !suppliers.length && <p className="mt-2 text-xs text-warning">Ask a Group Admin to assign an active supplier to this pub before adding products.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-9 gap-2" onClick={exportProducts}><Download size={15} /> Export CSV</Button>
          {showPrices && <Button variant="outline" className="h-9 gap-2" onClick={() => void exportStockAndPrices()} disabled={!products.some((product) => !product.recipeId)}><Download size={15} /> Stock &amp; prices PDF</Button>}
          {canEdit && suppliers.length > 0 && <Button variant="outline" className="h-9 gap-2" onClick={() => setBulkPasteOpen(true)}><ClipboardPaste size={15} /> Paste items</Button>}
          {canRetire && !suppliers.length && <Button nativeButton={false} render={<Link href="/suppliers" />} className="h-9 gap-2"><Plus size={15} /> Add supplier</Button>}
          {canEdit && suppliers.length > 0 && <Button className="h-9 gap-2" onClick={openNew}><PackagePlus size={15} /> Add product</Button>}
        </div>
      </section>

      {role === "Group Admin" && data.suppliers.some((supplier) => !supplier.archived && supplier.sites.length === 0) && <p className="rounded-md border border-warning/40 bg-card p-4 text-sm">Some suppliers are not assigned to a pub yet. Their product links are retained. <Link href="/suppliers" className="font-semibold text-primary underline">Open Suppliers to assign their pubs</Link> before counting or ordering their products.</p>}
      {pendingEntries.length > 0 && <section aria-label="Products needing setup" className="space-y-3 rounded-md border border-warning/40 bg-card p-4"><div><h2 className="text-sm font-semibold">Needs setup · {pendingEntries.length} unlisted stocktake items</h2><p className="mt-1 text-xs text-muted-foreground">These items were counted but are not in the main catalogue. A Group Admin must confirm the exact size, supplier and cost price. Recorded quantities stay in the same unit and return to the original stocktake; stock is posted only when that count is completed.</p></div>{pendingEntries.map(({ count, item }) => <div key={`${count.id}:${item.id}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"><div className="text-xs"><p className="font-semibold">{item.name} · {item.pack}</p><p className="text-muted-foreground">{siteName(count.siteId)} · {count.date} · {formatQuantity(unlistedItemTotal(item))} {item.unit} · Needs supplier &amp; price</p></div>{role === "Group Admin" && showPrices ? <Button size="sm" variant="outline" onClick={() => openPending(count.id, item.id)}>Set up product</Button> : <span className="text-xs text-muted-foreground">Awaiting Group Admin</span>}</div>)}</section>}
      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Stock catalogue</p>
            <h3 className="mt-1 font-heading text-[22px]">{formatQuantity(productGroups.length)} products · {formatQuantity(products.length)} stock items</h3>
          </div>
          <div className={`grid gap-2 ${allowedSiteIds.length > 1 ? "sm:grid-cols-[minmax(190px,1fr)_150px_150px_170px]" : "sm:grid-cols-[minmax(190px,1fr)_150px_170px]"}`}>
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
              <SelectContent><SelectItem value="all">All categories</SelectItem>{categories.map((item) => <SelectItem key={item} value={item}>{item === "Spirits" ? "All spirits" : item}</SelectItem>)}{[...spiritTypes, UNCLASSIFIED_SPIRITS].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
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
              {catalogueSections.map((section) => <Fragment key={section.label}>
                <TableRow className="bg-accent/35"><TableCell colSpan={5 + activeSiteIds.length + Number(showPrices) + Number(canEdit)} className="pl-5"><h4 className="text-sm font-semibold">{section.label}</h4></TableCell></TableRow>
                {section.groups.map((group) => <Fragment key={group.id}>
                {group.products[0].category === "Draught" && <TableRow className="bg-muted/30"><TableCell colSpan={5 + activeSiteIds.length + Number(showPrices) + Number(canEdit)} className="pl-5"><div className="flex items-center justify-between gap-3"><span><strong>{group.label}</strong><span className="ml-2 text-xs text-muted-foreground">{supplierName(group.products[0].supplierId)} · prices and stock per size</span></span>{canEdit && <Button variant="outline" size="sm" className="gap-1" onClick={() => openSize(group.products[0])}><Plus size={14} /> Add size</Button>}</div></TableCell></TableRow>}
                {group.products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell className="max-w-[220px] pl-5"><span className="block truncate font-semibold">{product.category === "Draught" ? product.pack : productLabel(product)}</span><span className="block truncate text-[10px] text-muted-foreground">{product.recipeId ? "Cocktail recipe · wastage tracking" : productCategoryLabel(product)}</span></TableCell>
                  <TableCell>{productCategoryLabel(product)}</TableCell>
                  <TableCell><span className="block text-xs">{productContainerDetails(product)?.volume ?? product.pack}</span><span className="text-[10px] text-muted-foreground">{productContainerDetails(product)?.case ?? `per ${productUnitLabel(product)}`}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{product.recipeId ? "—" : parLabel(product)}</TableCell>
                  {showPrices && <TableCell className="text-right font-semibold tabular-nums">{product.postMixWaterParts ? <span className="block">{money(product.cost)} / L syrup<span className="block text-[10px] font-normal text-muted-foreground">{money(product.cost / postMixDilutionFactor(product))} / L poured</span></span> : money(product.cost)}<ProductServingCosts product={product} /></TableCell>}
                  {activeSiteIds.map((id) => <TableCell key={id} className={`text-right font-semibold tabular-nums ${!product.recipeId && (product.stock[id] ?? 0) < parForSite(product, id) ? "text-warning" : ""}`}>{product.recipeId ? "—" : formatQuantity(product.stock[id] ?? 0)}</TableCell>)}
                  <TableCell className="max-w-[150px] truncate text-xs">{supplierName(product.supplierId)}</TableCell>
                  {canEdit && <TableCell>{!product.recipeId && <div className="flex items-center"><Button variant="ghost" size="icon-xs" aria-label={`Edit ${productLabel(product)} · ${product.pack}`} onClick={() => openEdit(product)}><Pencil size={14} /></Button><Button variant="ghost" size="icon-xs" aria-label={`Copy ${productLabel(product)} · ${product.pack}`} onClick={() => openCopy(product)}><Copy size={14} /></Button>{canRetire && <Button variant="ghost" size="icon-xs" aria-label={`Remove ${productLabel(product)} · ${product.pack}`} onClick={() => setProductToArchive(product)}><Archive size={14} /></Button>}</div>}</TableCell>}
                </TableRow>
              ))}</Fragment>)}</Fragment>)}
            </TableBody>
          </Table>
        </div>

        <div className="divide-y divide-border md:hidden">
          {catalogueSections.map((section) => <section key={section.label} aria-label={`${section.label} products`}>
            <h4 className="border-b border-border bg-accent/35 px-4 py-3 text-sm font-semibold">{section.label}</h4>
            {section.groups.map((group) => <Fragment key={group.id}>
            {group.products[0].category === "Draught" && <div className="flex items-center justify-between gap-3 bg-muted/30 p-4"><span className="min-w-0"><strong className="block text-sm">{group.label}</strong><span className="text-xs text-muted-foreground">{supplierName(group.products[0].supplierId)} · stock per size</span></span>{canEdit && <Button variant="outline" size="sm" className="shrink-0 gap-1" onClick={() => openSize(group.products[0])}><Plus size={14} /> Add size</Button>}</div>}
            {group.products.map((product) => (
            <article key={product.id} className="flex min-w-0 items-start gap-3 p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><PackagePlus size={16} /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold">{product.category === "Draught" ? product.pack : productLabel(product)}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{productCategoryLabel(product)} · {productPackagingSummary(product)}</p></div>
                  {canEdit && !product.recipeId && <div className="flex shrink-0"><Button variant="ghost" size="icon-xs" aria-label={`Edit ${productLabel(product)} · ${product.pack}`} onClick={() => openEdit(product)}><Pencil size={14} /></Button><Button variant="ghost" size="icon-xs" aria-label={`Copy ${productLabel(product)} · ${product.pack}`} onClick={() => openCopy(product)}><Copy size={14} /></Button>{canRetire && <Button variant="ghost" size="icon-xs" aria-label={`Remove ${productLabel(product)} · ${product.pack}`} onClick={() => setProductToArchive(product)}><Archive size={14} /></Button>}</div>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!product.recipeId && activeSiteIds.map((id) => <span key={id} className="rounded-sm bg-muted/55 px-2 py-1 text-[10px] text-muted-foreground">{sites.find((site) => site.id === id)?.town}: <strong className={`text-foreground tabular-nums ${(product.stock[id] ?? 0) < parForSite(product, id) ? "text-warning" : ""}`}>{formatQuantity(product.stock[id] ?? 0)}</strong><span> / {formatQuantity(parForSite(product, id))} par</span></span>)}
                  {product.recipeId && <span className="rounded-sm bg-muted/55 px-2 py-1 text-[10px] text-muted-foreground">Available in wastage records · edited with its recipe</span>}
                  {showPrices && <span className="rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground">{product.postMixWaterParts ? `${money(product.cost / postMixDilutionFactor(product))} / L poured` : `${money(product.cost)} / ${productUnitLabel(product)}`}<ProductServingCosts product={product} /></span>}
                </div>
                <p className="mt-2 truncate text-[10px] text-muted-foreground">{product.recipeId ? "House-made recipe" : `Supplier · ${supplierName(product.supplierId)}`}</p>
              </div>
            </article>
          ))}</Fragment>)}</section>)}
        </div>
        {products.length === 0 && <div className="grid min-h-56 place-items-center px-5 text-center"><div><p className="font-heading text-2xl">No products found</p><p className="mt-1 text-sm text-muted-foreground">Change your search or clear a filter.</p></div></div>}
        <div className="border-t border-border px-4 py-3 text-[10px] text-muted-foreground sm:px-5">{siteId === "group" ? `${activeSiteIds.length} assigned pub sites` : siteName(siteId)} · low stock highlights when on hand falls below par</div>
      </section>

      {canRetire && archivedProducts.length > 0 && <section className="rounded-md border border-border bg-muted/20 p-4 sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Retired products</p><h3 className="mt-1 font-heading text-xl">History kept</h3><p className="mt-1 max-w-[64ch] text-xs leading-5 text-muted-foreground">These products are hidden from new stock entries. Existing counts, paperwork and reports still use their saved details.</p></div><span className="rounded-sm bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">{formatQuantity(archivedProducts.length)}</span></div><div className="mt-3 divide-y divide-border rounded-md border border-border bg-card">{archivedProducts.map((product) => <div key={product.id} className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5"><span className="min-w-0"><span className="block truncate text-xs font-semibold">{productLabel(product)}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{productCategoryLabel(product)} · {productPackagingSummary(product)}</span></span><Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => restoreProduct(product)}><ArchiveRestore size={14} /> Restore</Button></div>)}</div></section>}

      <Dialog open={Boolean(sizeSource)} onOpenChange={(open) => { if (!open) setSizeSource(null); }}>
        <DialogContent className="max-w-md"><DialogHeader><DialogTitle>Add size · {sizeSource ? productLabel(sizeSource) : ""}</DialogTitle><DialogDescription>Same product and supplier, separate price, par and stock count. Existing sizes and balances stay unchanged.</DialogDescription></DialogHeader>
          <div className="space-y-3"><div className="space-y-1.5"><Label htmlFor="size-pack">Pack / size</Label><Input id="size-pack" value={sizeForm.pack} onChange={(event) => setSizeForm({ ...sizeForm, pack: event.target.value })} placeholder={sizeSource?.unit === "cask" ? "e.g. 18 gallon cask" : "e.g. 30L keg"} /><p className="text-xs text-muted-foreground">Counted per {sizeSource?.unit}. Include the volume and format.</p></div><div className="space-y-1.5"><Label htmlFor="size-cost">Price (£ per {sizeSource?.unit})</Label><Input id="size-cost" type="number" min="0" step="0.01" value={sizeForm.cost} onChange={(event) => setSizeForm({ ...sizeForm, cost: event.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="size-par">Default par for this size</Label><Input id="size-par" type="number" min="0" step="1" value={sizeForm.par} onChange={(event) => setSizeForm({ ...sizeForm, par: event.target.value })} /></div></div>
          <DialogFooter><Button variant="outline" onClick={() => setSizeSource(null)}>Cancel</Button><Button onClick={saveSize}>Add size</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <BulkPasteProductsDialog open={bulkPasteOpen} suppliers={suppliers} products={activeProducts.filter((product) => !product.recipeId)} sites={sites} showPrices={showPrices} onOpenChange={setBulkPasteOpen} onAddProduct={addProduct} />
      <Dialog open={productDialogOpen} onOpenChange={setProductDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-primary"><PackagePlus size={14} /> Catalogue</div>
            <DialogTitle className="font-heading text-2xl">{pendingSource ? "Set up counted product" : editingProduct ? "Edit product" : copyingProduct ? "Copy product" : "Add a product"}</DialogTitle>
            <DialogDescription>{pendingSource ? "Confirm supplier, exact pack size and cost price. Keep the recorded category and count unit. Quantities stay on the original stocktake and do not post to the ledger yet." : copyingProduct ? "Change the flavour or product details, then save this as a separate stock item." : "Set container volume, containers per case, and par so everyone counts the same units."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="product-name">Product name</Label><Input id="product-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. House pale ale" /></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="product-flavour">Flavour or variation <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="product-flavour" value={form.flavour} onChange={(event) => setForm({ ...form, flavour: event.target.value })} placeholder="e.g. Berry, Lime, Alcohol-free" maxLength={80} /><p className="text-xs leading-5 text-muted-foreground">Add the same product again with another flavour to count each one separately.</p></div>
            <div className="space-y-1.5">
              <Label htmlFor="product-category">Category</Label>
              <Select value={form.category} disabled={Boolean(pendingSource)} onValueChange={(value) => {
                if (!value) return;
                const nextCategory = value as StockCategory;
                setForm((current) => ({
                  ...current,
                  category: nextCategory,
                  unit: nextCategory === "Spirits" && current.category !== "Spirits"
                    ? editingProduct?.unit === "case" ? "case" : "each"
                    : bottleCountCategories.includes(nextCategory) && !bottleCountCategories.includes(current.category)
                    ? ["Spirits", "Wine"].includes(nextCategory) ? "bottle" : "case"
                    : nextCategory === "Soft Drinks" && current.category !== "Soft Drinks"
                      ? "case"
                      : current.unit,
                }));
              }}>
                <SelectTrigger id="product-category" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{categories.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {form.category === "Spirits" && <div className="space-y-1.5"><Label htmlFor="product-spirit-type">Spirit type</Label><Select value={form.spiritType || "unclassified"} onValueChange={(value) => value && setForm({ ...form, spiritType: value === "unclassified" ? "" : value as SpiritType })}><SelectTrigger id="product-spirit-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unclassified">{UNCLASSIFIED_SPIRITS}</SelectItem>{spiritTypes.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">Groups this product in the catalogue and stocktakes. Bottle sizes, stock units and balances stay unchanged.</p></div>}
            {form.category === "Draught" && <div className="space-y-1.5"><Label htmlFor="product-draught-type">Draught type</Label><Select value={form.draughtType || "automatic"} onValueChange={(value) => value && setForm({ ...form, draughtType: value === "automatic" ? "" : value as DraughtType })}><SelectTrigger id="product-draught-type" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="automatic">From pack · {draughtTypeLabel({ pack: form.pack, unit: form.unit })}</SelectItem>{draughtTypes.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">Beer, cider and cask share draught counting/wastage. This label does not change keg or cask sizes.</p></div>}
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
              {pendingSource ? <Input id="product-unit" readOnly value={form.unit} /> : form.category === "Spirits" && editingProduct?.unit !== "case" ? (
                <><Input id="product-unit" readOnly value="Each bottle" /><p className="text-xs text-muted-foreground">Cost and par are per individual bottle. Enter its volume in ml below.</p></>
              ) : bottleCountCategories.includes(form.category) ? (
                <>
                  <Select value={form.unit === "case" ? "case" : "bottle"} disabled={Boolean(form.category === "Spirits" && editingProduct?.unit === "case")} onValueChange={(value) => value && setForm((current) => ({ ...current, unit: value }))}>
                    <SelectTrigger id="product-unit" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="bottle">Each bottle or can</SelectItem><SelectItem value="case">Case</SelectItem></SelectContent>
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
            {form.category === "Spirits" && editingProduct?.unit === "case" && <p className="text-xs text-warning sm:col-span-2">This saved product is counted by case. Its unit is retained to protect existing stock and costs. Create a new individual-bottle product instead of converting this balance.</p>}
            {usesContainerDetails(form.category, form.unit) && <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="product-container-volume">Bottle / container volume (ml)</Label><Input id="product-container-volume" type="number" min="1" step="1" value={form.containerMl} onChange={(event) => setForm({ ...form, containerMl: event.target.value })} placeholder={form.category === "Spirits" ? "e.g. 700" : "e.g. 330"} /><p className="text-xs leading-5 text-muted-foreground">Volume of one bottle or container.</p></div>{form.unit === "case" && <div className="space-y-1.5"><Label htmlFor="product-case-size">Containers per case</Label><Input id="product-case-size" type="number" min="1" step="1" value={form.caseSize} onChange={(event) => setForm({ ...form, caseSize: event.target.value })} placeholder="e.g. 24" /><p className="text-xs leading-5 text-muted-foreground">Used when a count is entered as cases or individual bottles.</p></div>}</div>}
            {form.category === "Soft Drinks" && form.unit === "litre" && <div className="space-y-2 rounded-sm border border-border bg-muted/25 p-3 sm:col-span-2"><div className="space-y-1.5"><Label htmlFor="product-postmix-ratio">Water parts per 1 part syrup</Label><Input id="product-postmix-ratio" type="number" min="0.1" step="0.1" value={form.postMixWaterParts} onChange={(event) => setForm({ ...form, postMixWaterParts: event.target.value })} placeholder="e.g. 5" /><p className="text-xs leading-5 text-muted-foreground">Enter 5 for a 1:5 syrup-to-water mix. One litre of syrup then makes 6 litres poured.</p></div>{Number(form.postMixWaterParts) > 0 && Number(form.cost) >= 0 && <p className="text-sm font-medium text-primary">Poured drink cost · {money(Number(form.cost) / (1 + Number(form.postMixWaterParts)))} per litre</p>}</div>}
            <div className="space-y-1.5"><Label htmlFor="product-par">Default par level</Label><Input id="product-par" type="number" min="0" step="1" value={form.par} onChange={(event) => setForm({ ...form, par: event.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><div><p className="text-sm font-medium">Par by pub</p><p className="text-xs leading-5 text-muted-foreground">Set each target in {form.unit}. Leave a field blank to use the default par.</p></div><div className="grid gap-2 sm:grid-cols-2">{sites.map((site) => <div key={site.id} className="flex items-center justify-between gap-3 rounded-sm border border-border bg-muted/20 px-3 py-2"><Label htmlFor={`product-par-${site.id}`} className="min-w-0 truncate text-xs">{site.name}</Label><Input id={`product-par-${site.id}`} type="number" min="0" step="1" inputMode="numeric" aria-label={`${site.name} par level`} placeholder={`Default · ${form.par}`} value={form.sitePars[site.id] ?? ""} onChange={(event) => setForm((current) => ({ ...current, sitePars: { ...current.sitePars, [site.id]: event.target.value } }))} className="h-8 w-24 shrink-0 text-right tabular-nums" /></div>)}</div></div>
            {showPrices && <div className="space-y-1.5"><Label htmlFor="product-cost">{form.category === "Soft Drinks" && form.unit === "litre" ? "Cost (£ per litre of syrup)" : "Current cost (£)"}</Label><Input id="product-cost" type="number" min="0" step="0.01" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></div>}
            <div className="space-y-1.5"><Label htmlFor="product-supplier">Supplier</Label><Select value={form.supplierId} onValueChange={(value) => value && setForm({ ...form, supplierId: value })}><SelectTrigger id="product-supplier" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{data.suppliers.filter((supplier) => !supplier.archived || supplier.id === form.supplierId).map((supplier) => <SelectItem key={supplier.id} value={supplier.id}>{supplier.name}{supplier.archived ? " · removed" : ""}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setProductDialogOpen(false)}>Cancel</Button><Button className="gap-2" onClick={saveProduct} disabled={!suppliers.length}>{copyingProduct ? <Copy size={15} /> : <Plus size={15} />}{editingProduct ? "Save changes" : copyingProduct ? "Add copy" : "Save product"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(productToArchive)} onOpenChange={(open) => { if (!open) setProductToArchive(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Remove {productToArchive ? productLabel(productToArchive) : "this product"} from active products?</AlertDialogTitle><AlertDialogDescription>This hides the product from new stock entries and draught setup. Existing counts, supplier paperwork, stock history and reports stay unchanged. You can restore the product later.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep product</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={archiveProduct}>Remove product</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
