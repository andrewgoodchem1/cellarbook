"use client";

import { transferMovements } from "@/lib/cellar-transfer-units";

import { formatQuantity } from "@/lib/cellar-utils";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, FileDown, Info, TrendingDown, TrendingUp, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { downloadCsv, money } from "@/lib/cellar-utils";
import { productYields, salesWeeks } from "@/lib/cellar-sales";
import { productLabel, stockCategories, type CellarDocument, type Product, type Site, type StockCategory, type StockTransfer, type WeeklyProductSale } from "@/lib/cellar-data";
import { toast } from "sonner";

type ReportTab = "gross-profit" | "variance" | "deliveries";
type Period = "week" | "four-weeks" | "eight-weeks" | "quarter";

const categories = stockCategories;
const categoryOptions = ["All", ...categories];
const periodLabels: Record<Period, string> = {
  week: "This week",
  "four-weeks": "Last 4 weeks",
  "eight-weeks": "Last 8 weeks",
  quarter: "This quarter",
};
const numberFormat = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface ProductTotals {
  product: Product;
  sales: number;
  cogs: number;
  unitsSold: number;
}

interface VarianceRow extends ProductTotals {
  siteId: string;
  siteName: string;
  opening: number;
  deliveries: number;
  credits: number;
  transfers: number;
  closing: number;
  actualUsage: number;
  theoreticalUsage: number;
  varianceUnits: number;
  varianceValue: number;
  variancePct: number | null;
  band: "green" | "amber" | "red";
  varianceNote: string;
}

interface CategoryTotals {
  category: StockCategory;
  sales: number;
  cogs: number;
  grossProfit: number;
  gpPercent: number;
}

interface SupplierTotals {
  supplierId: string;
  name: string;
  documents: number;
  totalValue: number;
  credits: number;
  netValue: number;
  approvalDays: number | null;
}

function round(value: number, places = 2) {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
}

function scopedWeeks(period: Period) {
  if (period === "week") return salesWeeks.slice(-1);
  if (period === "four-weeks") return salesWeeks.slice(-4);
  if (period === "eight-weeks") return salesWeeks.slice(-8);
  return salesWeeks.filter((week) => week >= "2026-10-01");
}

function scopedSiteIds(allowedSiteIds: string[], siteId: string) {
  return siteId === "group" ? allowedSiteIds : allowedSiteIds.includes(siteId) ? [siteId] : [allowedSiteIds[0]].filter(Boolean);
}

function sumBy<T>(rows: T[], getValue: (row: T) => number) {
  return rows.reduce((total, row) => total + getValue(row), 0);
}

function cogsForSale(row: WeeklyProductSale, products: Product[]) {
  const product = products.find((item) => item.id === row.productId);
  const yieldPerUnit = productYields[row.productId];
  const catalogueCost = row.catalogueCost ?? product?.cost;
  return product && yieldPerUnit && catalogueCost !== undefined
    ? (catalogueCost / yieldPerUnit) * row.unitsSold
    : 0;
}

function categoryTotals(rows: WeeklyProductSale[], products: Product[], categoryFilter: string): CategoryTotals[] {
  return categories
    .filter((category) => categoryFilter === "All" || category === categoryFilter)
    .map((category) => {
      const productIds = new Set(products.filter((product) => product.category === category).map((product) => product.id));
      const categorySales = rows.filter((row) => productIds.has(row.productId));
      const sales = round(sumBy(categorySales, (row) => row.netSales));
      const cogs = round(sumBy(categorySales, (row) => cogsForSale(row, products)));
      const grossProfit = round(sales - cogs);
      return { category, sales, cogs, grossProfit, gpPercent: sales > 0 ? (grossProfit / sales) * 100 : 0 };
    });
}

function productTotals(rows: WeeklyProductSale[], products: Product[], categoryFilter: string): ProductTotals[] {
  const selectedProducts = products.filter((product) => categoryFilter === "All" || product.category === categoryFilter);
  return selectedProducts.flatMap((product) => {
    const productRows = rows.filter((row) => row.productId === product.id);
    if (!productRows.length) return [];
    const sales = sumBy(productRows, (row) => row.netSales);
    const cogs = sumBy(productRows, (row) => cogsForSale(row, products));
    return [{ product, sales, cogs, unitsSold: sumBy(productRows, (row) => row.unitsSold) }];
  });
}

function varianceTotals(rows: WeeklyProductSale[], products: Product[], sites: Site[], categoryFilter: string, transfersInPeriod: StockTransfer[], selectedSiteIds: string[], useLiveClosing: boolean): VarianceRow[] {
  return products
    .filter((product) => categoryFilter === "All" || product.category === categoryFilter)
    .flatMap((product) => selectedSiteIds.flatMap((siteId) => {
      const history = rows
        .filter((row) => row.productId === product.id && row.siteId === siteId)
        .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
      if (!history.length) return [];
      const siteSales = sumBy(history, (row) => row.netSales);
      const siteCogs = sumBy(history, (row) => cogsForSale(row, products));
      const unitsSold = sumBy(history, (row) => row.unitsSold);
      const opening = history[0]?.openingStock ?? 0;
      const deliveries = sumBy(history, (row) => row.deliveriesIn);
      const credits = sumBy(history, (row) => row.creditsOut);
      const recordedTransfers = transfersInPeriod
        .filter((transfer) => transfer.productId === product.id)
        .flatMap(transferMovements)
        .filter((movement) => movement.siteId === siteId && history.some((row) => row.weekStart === mondayForDate(movement.date)))
        .reduce((sum, movement) => sum + movement.quantity, 0);
      const transfers = sumBy(history, (row) => row.transfers) + recordedTransfers;
      const closing = useLiveClosing
        ? product.stock[siteId] ?? 0
        : history[history.length - 1]?.closingStock ?? 0;
      const actualUsage = Math.max(0, opening + deliveries + credits + transfers - closing);
      const yieldPerUnit = productYields[product.id] ?? 1;
      const theoreticalUsage = unitsSold / yieldPerUnit;
      const varianceUnits = actualUsage - theoreticalUsage;
      const averageCatalogueCost = unitsSold > 0
        ? sumBy(history, (row) => (row.catalogueCost ?? product.cost) * row.unitsSold) / unitsSold
        : product.cost;
      const varianceValue = round(varianceUnits * averageCatalogueCost);
      const variancePct = siteSales > 0 ? (varianceValue / siteSales) * 100 : null;
      const band: VarianceRow["band"] = variancePct === null || variancePct < 2 ? "green" : variancePct <= 4 ? "amber" : "red";
      const varianceNote = band === "red"
        ? `Recorded use was ${numberFormat.format(actualUsage * yieldPerUnit)} servings versus ${numberFormat.format(theoreticalUsage * yieldPerUnit)} theoretical; this suggests pour yield is worth checking.`
        : "";
      return [{
        product,
        siteId,
        siteName: sites.find((site) => site.id === siteId)?.name ?? "Selected pub",
        sales: siteSales,
        cogs: siteCogs,
        unitsSold,
        opening,
        deliveries,
        credits,
        transfers,
        closing,
        actualUsage,
        theoreticalUsage,
        varianceUnits,
        varianceValue,
        variancePct,
        band,
        varianceNote,
      }];
    }))
    .sort((a, b) => (b.variancePct ?? -Infinity) - (a.variancePct ?? -Infinity));
}

function documentLineValue(document: CellarDocument, productId?: string, products?: Product[], categoryFilter = "All") {
  return round(document.lines.reduce((total, line) => {
    if (productId && line.productId !== productId) return total;
    if (categoryFilter !== "All") {
      const product = products?.find((item) => item.id === line.productId);
      if (product?.category !== categoryFilter) return total;
    }
    const signed = document.type === "Credit note" || line.credit ? -Math.abs(line.lineTotal) : Math.abs(line.lineTotal);
    return total + signed;
  }, 0));
}

function reportBandClass(band: VarianceRow["band"]) {
  if (band === "red") return "border-destructive/30 bg-destructive/5";
  if (band === "amber") return "border-warning/30 bg-warning/5";
  return "border-success/25 bg-success/5";
}

function reportServingUnit(product: Product) {
  if (product.category === "Draught") return "pints";
  if (product.category === "Spirits") return "measures";
  if (product.category === "Wine") return "glasses";
  if (product.id === "napkins") return "covers";
  if (product.category === "Soft Drinks") return "servings";
  return "portions";
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("The CSV has an unfinished quoted field.");
  if (cell || row.length) {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
  }
  return rows;
}

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function squareDateToIso(value: string) {
  const trimmed = value.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slash) {
    const [, first, second, rawYear] = slash;
    const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    const month = Number(first) > 12 ? second : first;
    const day = Number(first) > 12 ? first : second;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  const timestamp = Date.parse(trimmed);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : "";
}

function mondayForDate(isoDate: string) {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function parseSquareSales(text: string, data: ReturnType<typeof useCellarBook>["data"], allowedSiteIds: string[], selectedSiteId: string) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("This CSV has no item sales rows.");
  const headers = rows[0].map(normalizeHeader);
  const findColumn = (aliases: string[]) => headers.findIndex((header) => aliases.includes(header));
  const dateIndex = findColumn(["date", "business date", "sale date", "order date"]);
  const productIndex = findColumn(["item name", "item", "product name", "product"]);
  const quantityIndex = findColumn(["quantity", "qty sold", "quantity sold", "qty"]);
  const netIndex = findColumn(["net sales", "net sales amount", "sales", "sales amount"]);
  const locationIndex = findColumn(["location name", "location", "site name", "site"]);
  if (dateIndex < 0 || productIndex < 0 || quantityIndex < 0 || netIndex < 0) {
    throw new Error("Use an itemized Square CSV with a date, item name, quantity and net sales column.");
  }
  if (locationIndex < 0 && selectedSiteId === "group") {
    throw new Error("Choose one pub in the site selector, or include a Location column in the Square CSV.");
  }
  const aggregate = new Map<string, { weekStart: string; siteId: string; productId: string; unitsSold: number; netSales: number }>();
  const catalog = new Map(data.products.filter((product) => !product.recipeId).map((product) => [normalizeHeader(productLabel(product)), product]));
  for (const cells of rows.slice(1)) {
    const isoDate = squareDateToIso(cells[dateIndex] ?? "");
    const weekStart = isoDate ? mondayForDate(isoDate) : "";
    if (!isoDate || !salesWeeks.includes(weekStart)) continue;
    const product = catalog.get(normalizeHeader(cells[productIndex] ?? ""));
    if (!product || !productYields[product.id]) continue;
    const rawQuantity = Number((cells[quantityIndex] ?? "").replace(/[£$,\s]/g, ""));
    const salesCell = cells[netIndex] ?? "";
    const rawSales = Number(salesCell.replace(/[£$,\s]/g, ""));
    if (!Number.isFinite(rawQuantity) || !Number.isFinite(rawSales)) continue;
    const location = normalizeHeader(cells[locationIndex] ?? "");
    const site = locationIndex >= 0
      ? data.sites.find((item) => normalizeHeader(item.name) === location || normalizeHeader(item.town) === location)
      : data.sites.find((item) => item.id === selectedSiteId);
    if (!site || !allowedSiteIds.includes(site.id)) continue;
    const key = `${weekStart}:${site.id}:${product.id}`;
    const existing = aggregate.get(key);
    aggregate.set(key, {
      weekStart,
      siteId: site.id,
      productId: product.id,
      unitsSold: round((existing?.unitsSold ?? 0) + rawQuantity, 3),
      netSales: round((existing?.netSales ?? 0) + rawSales, 2),
    });
  }
  if (!aggregate.size) throw new Error("No rows matched a CellarBook product and one of the last eight reporting weeks.");
  const importKeys = new Set([...aggregate.values()].map((row) => `${row.weekStart}:${row.siteId}`));
  return data.weeklySales
    .filter((row) => importKeys.has(`${row.weekStart}:${row.siteId}`))
    .map((row) => {
      const imported = aggregate.get(`${row.weekStart}:${row.siteId}:${row.productId}`);
      return { ...row, unitsSold: imported?.unitsSold ?? 0, netSales: imported?.netSales ?? 0, salesSource: "square-csv" as const };
    });
}

export default function ReportsView() {
  const { data, siteId, replaceWeeklySales, canDo, allowedSiteIds } = useCellarBook();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [period, setPeriod] = useState<Period>("four-weeks");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [activeTab, setActiveTab] = useState<ReportTab>("gross-profit");
  const [loadingTab, setLoadingTab] = useState(false);
  const siteIds = scopedSiteIds(allowedSiteIds, siteId);
  const weeks = scopedWeeks(period);
  const weekSet = new Set(weeks);
  const transfersInPeriod = data.transfers.filter((transfer) => transferMovements(transfer).some((movement) => weekSet.has(mondayForDate(movement.date)) && siteIds.includes(movement.siteId)));
  const useLiveClosing = weekSet.has(mondayForDate(new Date().toISOString().slice(0, 10)));
  const allSalesRows = data.weeklySales.filter((row) => weekSet.has(row.weekStart) && siteIds.includes(row.siteId));
  const salesRows = allSalesRows.filter((row) => {
    const product = data.products.find((item) => item.id === row.productId);
    return product && (categoryFilter === "All" || product.category === categoryFilter);
  });
  const categoriesSummary = categoryTotals(salesRows, data.products, categoryFilter);
  const productsSummary = productTotals(salesRows, data.products, categoryFilter);
  const varianceRows = varianceTotals(salesRows, data.products, data.sites, categoryFilter, transfersInPeriod, siteIds, useLiveClosing);
  const totalSales = round(sumBy(categoriesSummary, (row) => row.sales));
  const totalCogs = round(sumBy(categoriesSummary, (row) => row.cogs));
  const totalGrossProfit = round(sumBy(categoriesSummary, (row) => row.grossProfit));
  const grossPercent = totalSales > 0 ? (totalGrossProfit / totalSales) * 100 : 0;
  const siteComparison = data.sites.filter((site) => siteIds.includes(site.id)).map((site) => {
    const siteRows = salesRows.filter((row) => row.siteId === site.id);
    const sales = sumBy(siteRows, (row) => row.netSales);
    const cogs = sumBy(siteRows, (row) => cogsForSale(row, data.products));
    return { ...site, sales, cogs, grossProfit: sales - cogs, gpPercent: sales > 0 ? ((sales - cogs) / sales) * 100 : 0 };
  });
  const topProducts = [...productsSummary].sort((a, b) => (b.sales - b.cogs) - (a.sales - a.cogs)).slice(0, 5);
  const lowestMargins = productsSummary.filter((row) => row.sales > 0).sort((a, b) => (a.sales - a.cogs) / a.sales - (b.sales - b.cogs) / b.sales).slice(0, 5);
  const trend = weeks.map((weekStart) => {
    const weekRows = salesRows.filter((row) => row.weekStart === weekStart);
    const sales = sumBy(weekRows, (row) => row.netSales);
    const cogs = sumBy(weekRows, (row) => cogsForSale(row, data.products));
    const grossProfit = sales - cogs;
    return { weekStart, sales, cogs, grossProfit, gpPercent: sales > 0 ? (grossProfit / sales) * 100 : 0 };
  });
  const totalVariance = sumBy(varianceRows, (row) => row.varianceValue);
  const variancePercentOfSales = totalSales > 0 ? (totalVariance / totalSales) * 100 : 0;
  const redCount = varianceRows.filter((row) => row.band === "red").length;
  const periodDates = weeks.length ? { start: weeks[0], end: weeks[weeks.length - 1] } : null;
  const periodEndDate = (() => {
    if (!periodDates) return null;
    const date = new Date(`${periodDates.end}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 6);
    return date.toISOString().slice(0, 10);
  })();
  const periodDocuments = data.documents.filter((document) => {
    if (!periodDates || !siteIds.includes(document.siteId) || document.date < periodDates.start) return false;
    if (periodEndDate && document.date > periodEndDate) return false;
    return categoryFilter === "All" || document.lines.some((line) => data.products.find((product) => product.id === line.productId)?.category === categoryFilter);
  });
  const supplierRows: SupplierTotals[] = data.suppliers.map((supplier) => {
    const docs = periodDocuments.filter((document) => document.supplierId === supplier.id);
    const totalValue = sumBy(docs.filter((document) => document.type !== "Credit note"), (document) => Math.abs(documentLineValue(document, undefined, data.products, categoryFilter)));
    const credits = sumBy(docs.filter((document) => document.type === "Credit note"), (document) => Math.abs(documentLineValue(document, undefined, data.products, categoryFilter)));
    const approvalIntervals = docs.filter((document) => document.type === "Delivery note").flatMap((document) => {
      const approvals = (document.auditTrail ?? []).filter((entry) => entry.action.toLowerCase().includes("approved"));
      return approvals.flatMap((approval) => {
        const deliveredAt = new Date(`${document.deliveryDate}T12:00:00Z`).getTime();
        const approvedAt = new Date(approval.timestamp).getTime();
        const days = (approvedAt - deliveredAt) / 86_400_000;
        return Number.isFinite(days) && days >= 0 ? [days] : [];
      });
    });
    return {
      supplierId: supplier.id,
      name: supplier.name,
      documents: docs.length,
      totalValue,
      credits,
      netValue: totalValue - credits,
      approvalDays: approvalIntervals.length ? sumBy(approvalIntervals, (value) => value) / approvalIntervals.length : null,
    };
  }).filter((row) => row.documents > 0).sort((a, b) => b.netValue - a.netValue);
  const priceMovements = useMemo(() => {
    const purchaseLines = data.documents
      .filter((document) => document.status === "Approved" && document.type !== "Credit note" && siteIds.includes(document.siteId) && document.date <= (periodEndDate ?? ""))
      .flatMap((document) => document.lines.filter((line) => line.productId).map((line) => ({ document, line })))
      .sort((a, b) => a.document.date.localeCompare(b.document.date));
    const lastCost = new Map(data.products.map((product) => [product.id, product.cost]));
    const found: Array<{ product: Product; supplier: string; date: string; oldCost: number; newCost: number; changePct: number; impact: number }> = [];
    for (const { document, line } of purchaseLines) {
      if (!line.productId) continue;
      const product = data.products.find((item) => item.id === line.productId);
      if (!product || (categoryFilter !== "All" && product.category !== categoryFilter)) continue;
      const oldCost = lastCost.get(product.id);
      if (oldCost !== undefined && line.unitCost > oldCost + 0.005 && periodDates && periodEndDate && document.date >= periodDates.start && document.date <= periodEndDate) {
        const volume = sumBy(salesRows.filter((row) => row.productId === product.id), (row) => row.unitsSold) / (productYields[product.id] ?? 1);
        found.push({ product, supplier: data.suppliers.find((item) => item.id === document.supplierId)?.name ?? "Supplier", date: document.date, oldCost, newCost: line.unitCost, changePct: ((line.unitCost - oldCost) / oldCost) * 100, impact: (line.unitCost - oldCost) * volume });
      }
      lastCost.set(product.id, line.unitCost);
    }
    return found.sort((a, b) => b.impact - a.impact);
  }, [data.documents, data.products, data.suppliers, categoryFilter, periodDates?.start, periodEndDate, salesRows, siteIds.join("|")]);

  const marginRead = (() => {
    const deviations = productsSummary.flatMap((productRow) => {
      if (productRow.sales <= 0) return [];
      const peers = productsSummary.filter((peer) => peer.product.category === productRow.product.category && peer.product.id !== productRow.product.id && peer.sales > 0);
      const peerSales = sumBy(peers, (peer) => peer.sales);
      if (!peerSales) return [];
      const peerCogs = sumBy(peers, (peer) => peer.cogs);
      const productMargin = ((productRow.sales - productRow.cogs) / productRow.sales) * 100;
      const peerMargin = ((peerSales - peerCogs) / peerSales) * 100;
      return [{ productRow, difference: productMargin - peerMargin }];
    }).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
    const largest = deviations[0];
    if (!largest || Math.abs(largest.difference) < 1) return "Margins are in line with the group this period.";

    const { productRow, difference } = largest;
    const direction = difference < 0 ? "below" : "above";
    const points = percentFormat.format(Math.abs(difference));
    const redVariance = varianceRows
      .filter((row) => row.product.id === productRow.product.id && row.band === "red")
      .sort((a, b) => (b.variancePct ?? 0) - (a.variancePct ?? 0))[0];

    return redVariance
      ? `${productLabel(productRow.product)} GP is ${points} points ${direction} other ${productRow.product.category} products; ${redVariance.siteName} stock variance suggests its serving yield is worth checking.`
      : `${productLabel(productRow.product)} GP is ${points} points ${direction} other ${productRow.product.category} products; its selling price and cost are worth checking.`;
  })();

  const handleTabChange = (value: string | null) => {
    if (!value || value === activeTab) return;
    setActiveTab(value as ReportTab);
    setLoadingTab(true);
    window.setTimeout(() => setLoadingTab(false), 220);
  };

  const exportCurrentTab = () => {
    if (activeTab === "gross-profit") {
      downloadCsv("cellarbook-gross-profit.csv", [["Category", "Net sales (£)", "COGS (£)", "Gross profit (£)", "GP %"], ...categoriesSummary.map((row) => [row.category, round(row.sales).toFixed(2), round(row.cogs).toFixed(2), round(row.grossProfit).toFixed(2), row.sales > 0 ? percentFormat.format(row.gpPercent) : "Not directly sold"])]);
      return;
    }
    if (activeTab === "variance") {
      downloadCsv("cellarbook-stock-variance.csv", [["Pub", "Product", "Category", "Opening stock", "Deliveries in", "Credits out", "Transfers", "Closing stock", "Actual usage", "Theoretical usage", "Variance units", "Variance (£)", "Variance % of sales"], ...varianceRows.map((row) => [row.siteName, productLabel(row.product), row.product.category, round(row.opening, 3), round(row.deliveries, 3), round(Math.abs(row.credits), 3), round(row.transfers, 3), round(row.closing, 3), round(row.actualUsage, 3), round(row.theoreticalUsage, 3), round(row.varianceUnits, 3), round(row.varianceValue).toFixed(2), row.variancePct === null ? "No direct sales" : percentFormat.format(row.variancePct)])]);
      return;
    }
    downloadCsv("cellarbook-deliveries-pricing.csv", [["Supplier", "Documents", "Total value (£)", "Credits (£)", "Net value (£)", "Average delivery-to-approval (days)"], ...supplierRows.map((row) => [row.name, row.documents, round(row.totalValue).toFixed(2), round(row.credits).toFixed(2), round(row.netValue).toFixed(2), row.approvalDays === null ? "Not recorded" : round(row.approvalDays, 1)]), [], ["Price increases"], ["Product", "Supplier", "Old unit cost (£)", "New unit cost (£)", "Change %", "Period volume impact (£)"], ...priceMovements.map((row) => [productLabel(row.product), row.supplier, row.oldCost.toFixed(2), row.newCost.toFixed(2), percentFormat.format(row.changePct), round(row.impact).toFixed(2)])]);
  };

  const activeLabel = siteId === "group" ? "All sites" : data.sites.find((site) => site.id === siteIds[0])?.name ?? "Selected site";
  const squareImported = salesRows.some((row) => row.salesSource === "square-csv");
  const hasSalesData = salesRows.length > 0 && totalSales > 0;
  const cogsByCategory = categoriesSummary;
  const chartValues = trend.map((item) => item.gpPercent);
  const chartMax = Math.max(1, ...chartValues);
  const chartMin = Math.min(...chartValues, chartMax - 8);
  const chartPoints = chartValues.map((value, index) => {
    const x = trend.length <= 1 ? 320 : 18 + (index * 604) / (trend.length - 1);
    const y = 128 - ((value - chartMin) / Math.max(chartMax - chartMin, 1)) * 96;
    return `${x},${y}`;
  }).join(" ");

  const importSquareFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const records = parseSquareSales(await file.text(), data, siteIds, siteId);
      replaceWeeklySales(records);
      toast.success("Square sales imported", { description: "Matched weeks and products now use the imported figures. Stock movements still come from CellarBook records." });
    } catch (error) {
      toast.error("Square CSV wasn’t imported", { description: error instanceof Error ? error.message : "Check the file and try again." });
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  if (!canDo("view-prices")) return <Card className="border-dashed shadow-none"><CardContent className="grid min-h-64 place-items-center px-5 py-10 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-primary"><Info size={20} /></span><h2 className="mt-4 font-heading text-2xl">Reports are locked for this role</h2><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">Ask a Group Admin to enable report access in the role permissions.</p></div></CardContent></Card>;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="max-w-[76ch] text-sm leading-6 text-muted-foreground">What the stock taker needs: how much you sold, what it should have cost, and where the stock went missing.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground"><Badge variant="outline" className={squareImported ? "border-success/40 bg-success/10 text-success" : "border-accent/60 bg-accent/35 text-accent-foreground"}>{squareImported ? "Square CSV imported" : "CellarBook records"}</Badge><span>{activeLabel} · based on recorded stock and deliveries</span></div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Select value={period} onValueChange={(value) => value && setPeriod(value as Period)}>
            <SelectTrigger aria-label="Report period" className="h-10 min-w-0 sm:w-40"><SelectValue /></SelectTrigger>
            <SelectContent align="end">{Object.entries(periodLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={(value) => value && setCategoryFilter(value)}>
            <SelectTrigger aria-label="Report category" className="h-10 min-w-0 sm:w-44"><SelectValue /></SelectTrigger>
            <SelectContent align="end">{categoryOptions.map((category) => <SelectItem key={category} value={category}>{category === "All" ? "All categories" : category}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" className="h-10 gap-2" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Import Square CSV</Button>
          <Button variant="outline" className="col-span-2 h-10 gap-2 sm:col-span-1" onClick={exportCurrentTab}><Download size={15} /> Export CSV</Button>
          <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Choose itemized Square sales CSV" onChange={(event) => void importSquareFile(event.target.files?.[0])} />
        </div>
      </section>
      <p className="-mt-3 text-[10px] leading-4 text-muted-foreground">Import an itemised Square sales CSV. Item names need to match your catalogue; record deliveries and credits in CellarBook so stock variance uses your pub’s movement records.</p>

      {!hasSalesData && <section className="flex flex-col gap-3 rounded-md border border-warning/30 bg-warning/5 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><Info size={17} className="mt-0.5 shrink-0 text-warning" /><div><p className="text-sm font-semibold">Sales figures are needed for this period</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Gross profit and stock variance are calculated from product sales. No sales rows are recorded for this site and period yet.</p></div></div><Button nativeButton={false} render={<Link href="/settings" />} variant="outline" size="sm" className="shrink-0">Review settings</Button></section>}

      <Tabs value={activeTab} onValueChange={handleTabChange} className="min-w-0 gap-4">
        <TabsList className="grid h-auto w-full grid-cols-3 rounded-md border border-border bg-card p-1 sm:w-fit sm:min-w-[510px]">
          <TabsTrigger value="gross-profit" className="min-h-10 whitespace-normal px-2 text-[11px] sm:text-sm">Gross profit</TabsTrigger>
          <TabsTrigger value="variance" className="min-h-10 whitespace-normal px-2 text-[11px] sm:text-sm">Stock variance</TabsTrigger>
          <TabsTrigger value="deliveries" className="min-h-10 whitespace-normal px-2 text-[11px] sm:text-sm">Deliveries &amp; pricing</TabsTrigger>
        </TabsList>

        <TabsContent value="gross-profit" className="space-y-5">
          {loadingTab ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28 rounded-md" />)}</div> : hasSalesData ? <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[{ label: "Net sales", value: money(totalSales), note: periodLabels[period] }, { label: "Cost of goods sold", value: money(totalCogs), note: "Catalogue cost ÷ product yield" }, { label: "Gross profit", value: money(totalGrossProfit), note: "Net sales less COGS" }, { label: "GP%", value: `${percentFormat.format(grossPercent)}%`, note: "Gross profit ÷ net sales" }].map((metric) => <Card key={metric.label} className="gap-0 py-0"><CardContent className="p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">{metric.label}</p><p className="mt-2 font-heading text-3xl leading-none tabular-nums">{metric.value}</p><p className="mt-2 text-[10px] text-muted-foreground">{metric.note}</p></CardContent></Card>)}
            </section>

            <Card className="gap-0 py-0">
              <CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Gross profit by category</CardTitle></CardHeader>
              <CardContent className="p-0">
                <div className="hidden overflow-x-auto min-[641px]:block"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-muted/45 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">Net sales</th><th className="px-4 py-3 text-right">COGS</th><th className="px-4 py-3 text-right">GP£</th><th className="px-4 py-3 text-right">GP%</th></tr></thead><tbody className="divide-y divide-border">{cogsByCategory.map((row) => <tr key={row.category}><td className="px-4 py-3 font-semibold">{row.category}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.sales)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.cogs)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.grossProfit)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{row.sales > 0 ? `${percentFormat.format(row.gpPercent)}%` : "—"}</td></tr>)}</tbody><tfoot className="border-t border-border bg-muted/25 font-semibold"><tr><td className="px-4 py-3">Total</td><td className="px-4 py-3 text-right tabular-nums">{money(totalSales)}</td><td className="px-4 py-3 text-right tabular-nums">{money(totalCogs)}</td><td className="px-4 py-3 text-right tabular-nums">{money(totalGrossProfit)}</td><td className="px-4 py-3 text-right tabular-nums">{percentFormat.format(grossPercent)}%</td></tr></tfoot></table></div>
                <div className="divide-y divide-border min-[641px]:hidden">{cogsByCategory.map((row) => <article key={row.category} className="space-y-2 p-4"><div className="flex items-center justify-between"><span className="font-semibold">{row.category}</span><Badge variant="secondary" className="tabular-nums">{row.sales > 0 ? `${percentFormat.format(row.gpPercent)}% GP` : "No direct sales"}</Badge></div><div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]"><span className="text-muted-foreground">Net sales</span><span className="text-right tabular-nums">{money(row.sales)}</span><span className="text-muted-foreground">COGS</span><span className="text-right tabular-nums">{money(row.cogs)}</span><span className="text-muted-foreground">Gross profit</span><span className="text-right font-semibold tabular-nums">{money(row.grossProfit)}</span></div></article>)}</div>
              </CardContent>
            </Card>

            {siteId === "group" && <Card className="gap-0 py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Pub comparison</CardTitle></CardHeader><CardContent className="p-0"><div className="hidden overflow-x-auto min-[641px]:block"><table className="w-full min-w-[520px] text-left text-xs"><thead className="bg-muted/45 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">Site</th><th className="px-4 py-3 text-right">Net sales</th><th className="px-4 py-3 text-right">COGS</th><th className="px-4 py-3 text-right">Gross profit</th><th className="px-4 py-3 text-right">GP%</th></tr></thead><tbody className="divide-y divide-border">{siteComparison.map((row) => { const weakest = row.gpPercent === Math.min(...siteComparison.filter((site) => site.sales > 0).map((site) => site.gpPercent)); return <tr key={row.id} className={weakest ? "bg-warning/5" : ""}><td className="px-4 py-3 font-semibold">{row.name}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.sales)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.cogs)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.grossProfit)}</td><td className={`px-4 py-3 text-right font-semibold tabular-nums ${weakest ? "text-warning" : ""}`}>{percentFormat.format(row.gpPercent)}%{weakest ? " · lowest" : ""}</td></tr>; })}</tbody></table></div><div className="divide-y divide-border min-[641px]:hidden">{siteComparison.map((row) => <article key={row.id} className="p-4"><div className="flex justify-between gap-3"><span className="font-semibold">{row.name}</span><span className="tabular-nums">{percentFormat.format(row.gpPercent)}% GP</span></div><p className="mt-1 text-[11px] text-muted-foreground">Sales {money(row.sales)} · COGS {money(row.cogs)} · GP {money(row.grossProfit)}</p></article>)}</div></CardContent></Card>}

            <section className="grid gap-4 xl:grid-cols-2">
              <Card className="gap-0 py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Top 5 products by GP£</CardTitle></CardHeader><CardContent className="divide-y divide-border p-0">{topProducts.map((row, index) => <div key={row.product.id} className="flex items-center gap-3 px-4 py-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-semibold text-primary">{formatQuantity(index + 1)}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{productLabel(row.product)}</span><span className="text-[10px] text-muted-foreground">{row.product.category} · sales {money(row.sales)}</span></span><strong className="shrink-0 text-xs tabular-nums">{money(row.sales - row.cogs)}</strong></div>)}</CardContent></Card>
              <Card className="gap-0 py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Lowest GP% · 5 products</CardTitle></CardHeader><CardContent className="divide-y divide-border p-0">{lowestMargins.map((row, index) => <div key={row.product.id} className="flex items-center gap-3 px-4 py-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent/60 text-[10px] font-semibold text-accent-foreground">{formatQuantity(index + 1)}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{productLabel(row.product)}</span><span className="text-[10px] text-muted-foreground">{row.product.category} · GP {money(row.sales - row.cogs)}</span></span><strong className="shrink-0 text-xs tabular-nums">{percentFormat.format(row.sales > 0 ? ((row.sales - row.cogs) / row.sales) * 100 : 0)}%</strong></div>)}</CardContent></Card>
            </section>

            <Card className="gap-0 py-0"><CardHeader className="flex flex-row items-center justify-between border-b border-border px-4 py-3"><div><CardTitle className="font-heading text-xl">Weekly GP trend</CardTitle><p className="mt-1 text-[10px] text-muted-foreground">Net sales less theoretical COGS, by week</p></div><TrendingUp size={17} className="text-primary" /></CardHeader><CardContent className="p-4"><div className="h-40 w-full"><svg role="img" aria-label="Weekly gross profit percentage trend" viewBox="0 0 640 160" className="h-full w-full"><line x1="18" x2="622" y1="128" y2="128" stroke="var(--border)" strokeWidth="1" /><line x1="18" x2="622" y1="76" y2="76" stroke="var(--border)" strokeWidth="1" strokeDasharray="3 5" /><polyline points={chartPoints} fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{trend.map((item, index) => { const [x, y] = chartPoints.split(" ")[index]?.split(",") ?? ["0", "0"]; return <g key={item.weekStart}><circle cx={x} cy={y} r="4" fill="var(--primary)" /><text x={x} y="151" textAnchor="middle" fill="var(--muted-foreground)" fontSize="9">{item.weekStart.slice(5)}</text><text x={x} y={Number(y) - 9} textAnchor="middle" fill="var(--foreground)" fontSize="9">{percentFormat.format(item.gpPercent)}%</text></g>; })}</svg></div></CardContent></Card>
            <p className="rounded-sm border-l-2 border-[var(--brass)] bg-accent/25 px-4 py-3 text-xs leading-5 text-foreground">{marginRead}</p>
          </> : <p className="rounded-md border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">No product sales are recorded for this selection yet.</p>}
        </TabsContent>

        <TabsContent value="variance" className="space-y-5">
          {loadingTab ? <div className="grid gap-3 sm:grid-cols-3">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-28 rounded-md" />)}</div> : hasSalesData ? <>
            <section className="grid gap-3 sm:grid-cols-3">
              {[{ label: "Total variance £", value: money(totalVariance), note: "Actual usage less theoretical usage" }, { label: "Variance as % of sales", value: `${percentFormat.format(variancePercentOfSales)}%`, note: "Net variance divided by net sales" }, { label: "Red-line products", value: String(redCount), note: "Above 4% of product sales value" }].map((metric) => <Card key={metric.label} className="gap-0 py-0"><CardContent className="p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">{metric.label}</p><p className="mt-2 font-heading text-3xl leading-none tabular-nums">{metric.value}</p><p className="mt-2 text-[10px] text-muted-foreground">{metric.note}</p></CardContent></Card>)}
            </section>
            <div className="flex flex-wrap gap-2 text-[10px]"><Badge className="border-success/30 bg-success/10 text-success">Green · under 2%</Badge><Badge className="border-warning/30 bg-warning/10 text-warning">Amber · 2–4%</Badge><Badge className="border-destructive/30 bg-destructive/10 text-destructive">Red · over 4%</Badge></div>
            <Card className="gap-0 overflow-hidden py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Usage against sales · worst variance first</CardTitle><p className="text-[10px] text-muted-foreground">Actual usage = opening + deliveries + credits out + transfers − closing. Credits are signed stock reductions.</p></CardHeader><CardContent className="p-0">
              <div className="hidden overflow-x-auto min-[641px]:block">
                <table className="w-full min-w-[1320px] text-left text-[11px]">
                  <thead className="bg-muted/45 text-[9px] uppercase tracking-wide text-muted-foreground">
                    <tr><th className="px-3 py-3">Product</th><th className="px-3 py-3">Pub</th><th className="px-3 py-3 text-right">Opening</th><th className="px-3 py-3 text-right">Deliveries</th><th className="px-3 py-3 text-right">Credits</th><th className="px-3 py-3 text-right">Transfers</th><th className="px-3 py-3 text-right">Closing</th><th className="px-3 py-3 text-right">Actual use</th><th className="px-3 py-3 text-right">Theoretical</th><th className="px-3 py-3 text-right">Variance</th><th className="px-3 py-3 text-right">Variance £</th><th className="px-3 py-3 text-right">% of sales</th><th className="px-3 py-3">Band</th><th className="px-3 py-3">Stock movements</th></tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {varianceRows.map((row) => (
                      <tr key={`${row.siteId}:${row.product.id}`} className={reportBandClass(row.band)}>
                        <td className="px-3 py-3"><span className="block font-semibold">{productLabel(row.product)}</span><span className="text-[9px] text-muted-foreground">{row.product.category} · {row.product.unit}</span>{row.band === "red" && <span className="mt-1 block max-w-[220px] text-[9px] leading-4 text-destructive">{row.varianceNote}</span>}</td>
                        <td className="px-3 py-3">{row.siteName}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(row.opening)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(row.deliveries)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(Math.abs(row.credits))}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(row.transfers)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(row.closing)}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{numberFormat.format(row.actualUsage)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{numberFormat.format(row.theoreticalUsage)}</td>
                        <td className={`px-3 py-3 text-right font-semibold tabular-nums ${row.varianceValue > 0 ? "text-destructive" : "text-success"}`}>{row.varianceUnits > 0 ? "+" : ""}{numberFormat.format(row.varianceUnits)} {row.product.unit}</td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums">{money(row.varianceValue)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{row.variancePct === null ? "—" : `${percentFormat.format(row.variancePct)}%`}</td>
                        <td className="px-3 py-3"><Badge className={row.band === "red" ? "border-destructive/30 bg-destructive/10 text-destructive" : row.band === "amber" ? "border-warning/30 bg-warning/10 text-warning" : "border-success/30 bg-success/10 text-success"}>{row.band}</Badge></td>
                        <td className="px-3 py-3"><Link href={`/ledger?product=${encodeURIComponent(row.product.id)}`} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">Open trail <FileDown size={12} /></Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="divide-y divide-border min-[641px]:hidden">
                {varianceRows.map((row) => (
                  <article key={`${row.siteId}:${row.product.id}`} className={`space-y-3 border-l-2 p-4 ${row.band === "red" ? "border-l-destructive" : row.band === "amber" ? "border-l-warning" : "border-l-success"}`}>
                    <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-xs font-semibold">{productLabel(row.product)}</p><p className="text-[10px] text-muted-foreground">{row.siteName} · {row.product.category} · {row.product.unit}</p></div><Badge className={row.band === "red" ? "border-destructive/30 bg-destructive/10 text-destructive" : row.band === "amber" ? "border-warning/30 bg-warning/10 text-warning" : "border-success/30 bg-success/10 text-success"}>{row.variancePct === null ? "No sales" : `${percentFormat.format(row.variancePct)}%`}</Badge></div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px]"><span className="text-muted-foreground">Opening → closing</span><span className="text-right tabular-nums">{numberFormat.format(row.opening)} → {numberFormat.format(row.closing)}</span><span className="text-muted-foreground">Deliveries · credits · transfers</span><span className="text-right tabular-nums">{numberFormat.format(row.deliveries)} · {numberFormat.format(Math.abs(row.credits))} · {numberFormat.format(row.transfers)}</span><span className="text-muted-foreground">Actual · theoretical use</span><span className="text-right tabular-nums">{numberFormat.format(row.actualUsage)} · {numberFormat.format(row.theoreticalUsage)}</span><span className="text-muted-foreground">Variance · value</span><span className={`text-right font-semibold tabular-nums ${row.varianceValue > 0 ? "text-destructive" : "text-success"}`}>{numberFormat.format(row.varianceUnits)} {row.product.unit} · {money(row.varianceValue)}</span></div>
                    {row.band === "red" && <p className="text-[10px] leading-4 text-destructive">{row.varianceNote}</p>}
                    <Link href={`/ledger?product=${encodeURIComponent(row.product.id)}`} className="inline-flex text-[10px] font-semibold text-primary hover:underline">Open this product’s movements →</Link>
                  </article>
                ))}
              </div>
            </CardContent></Card>
          </> : <p className="rounded-md border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">No product sales are recorded for this selection yet.</p>}
        </TabsContent>

        <TabsContent value="deliveries" className="space-y-5">
          {loadingTab ? <Skeleton className="h-72 rounded-md" /> : <>
            <Card className="gap-0 overflow-hidden py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Supplier paperwork</CardTitle><p className="text-[10px] text-muted-foreground">Approval timing uses approval events recorded in each document’s audit trail only.</p></CardHeader><CardContent className="p-0">{supplierRows.length ? <><div className="hidden overflow-x-auto min-[641px]:block"><table className="w-full min-w-[740px] text-left text-xs"><thead className="bg-muted/45 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">Supplier</th><th className="px-4 py-3 text-right">Documents</th><th className="px-4 py-3 text-right">Total value</th><th className="px-4 py-3 text-right">Credits received</th><th className="px-4 py-3 text-right">Net value</th><th className="px-4 py-3 text-right">Avg. days to approve</th></tr></thead><tbody className="divide-y divide-border">{supplierRows.map((row) => <tr key={row.supplierId}><td className="px-4 py-3 font-semibold">{row.name}</td><td className="px-4 py-3 text-right tabular-nums">{formatQuantity(row.documents)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.totalValue)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.credits)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.netValue)}</td><td className="px-4 py-3 text-right tabular-nums">{row.approvalDays === null ? "Not recorded" : `${percentFormat.format(row.approvalDays)} days`}</td></tr>)}</tbody></table></div><div className="divide-y divide-border min-[641px]:hidden">{supplierRows.map((row) => <article key={row.supplierId} className="space-y-2 p-4"><div className="flex justify-between gap-3"><span className="min-w-0 truncate text-xs font-semibold">{row.name}</span><span className="shrink-0 text-[10px] text-muted-foreground">{formatQuantity(row.documents)} docs</span></div><div className="grid grid-cols-2 gap-y-1 text-[10px]"><span className="text-muted-foreground">Total value</span><span className="text-right tabular-nums">{money(row.totalValue)}</span><span className="text-muted-foreground">Credits</span><span className="text-right tabular-nums">{money(row.credits)}</span><span className="text-muted-foreground">Net value</span><span className="text-right font-semibold tabular-nums">{money(row.netValue)}</span><span className="text-muted-foreground">Avg. days to approve</span><span className="text-right tabular-nums">{row.approvalDays === null ? "Not recorded" : `${percentFormat.format(row.approvalDays)} days`}</span></div></article>)}</div></> : <p className="p-6 text-sm text-muted-foreground">No supplier paperwork was recorded for this selection.</p>}</CardContent></Card>
            <Card className="gap-0 overflow-hidden py-0"><CardHeader className="border-b border-border px-4 py-3"><CardTitle className="font-heading text-xl">Price movements</CardTitle><p className="text-[10px] text-muted-foreground">Approved supplier lines are compared in date order; impact uses this period’s product volume.</p></CardHeader><CardContent className="p-0">{priceMovements.length ? <><div className="hidden overflow-x-auto min-[641px]:block"><table className="w-full min-w-[800px] text-left text-xs"><thead className="bg-muted/45 text-[10px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">Supplier</th><th className="px-4 py-3 text-right">Old unit cost</th><th className="px-4 py-3 text-right">New unit cost</th><th className="px-4 py-3 text-right">Change</th><th className="px-4 py-3 text-right">Period volume impact</th></tr></thead><tbody className="divide-y divide-border">{priceMovements.map((row) => <tr key={`${row.product.id}-${row.date}`}><td className="px-4 py-3 font-semibold">{productLabel(row.product)}</td><td className="px-4 py-3">{row.supplier}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.oldCost)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.newCost)}</td><td className="px-4 py-3 text-right font-semibold text-warning tabular-nums">+{percentFormat.format(row.changePct)}%</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.impact)}</td></tr>)}</tbody></table></div><div className="divide-y divide-border min-[641px]:hidden">{priceMovements.map((row) => <article key={`${row.product.id}-${row.date}`} className="space-y-2 p-4"><div className="flex justify-between gap-3"><span className="text-xs font-semibold">{productLabel(row.product)}</span><span className="text-xs font-semibold text-warning tabular-nums">+{percentFormat.format(row.changePct)}%</span></div><p className="text-[10px] text-muted-foreground">{row.supplier} · {money(row.oldCost)} → {money(row.newCost)}</p><p className="text-[10px]">Period volume impact <strong className="tabular-nums">{money(row.impact)}</strong></p></article>)}</div></> : <div className="p-6 text-sm text-muted-foreground"><div className="flex items-center gap-2"><TrendingDown size={15} /> No approved price increases were found in this period.</div></div>}</CardContent></Card>
          </>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
