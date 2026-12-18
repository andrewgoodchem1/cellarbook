"use client";

import { sortWastageReportRows, spiritWastageQuantityLabel, wastageCategory } from "@/lib/cellar-wastage-format";
import { wastagePickerProducts, wastageGroupKey, wastageDisplayName, draughtWastageEstimate } from "@/lib/cellar-draught-wastage-groups";
import { productsForPubDraught } from "@/lib/cellar-draught-setup";
import { Checkbox } from "@/components/ui/checkbox";
import { productsForPubWastage, productsForWastageEntry, searchWastageProducts } from "@/lib/cellar-wastage-products";
import WastageSyncPanel from "@/components/cellar-book/WastageSyncPanel";
import PendingTransfersPanel from "@/components/cellar-book/PendingTransfersPanel";

import { wastageTransferRows, wastageTransferCsv } from "@/lib/cellar-wastage-transfers";
import { recipeWastageDescription, recipeWastageSnapshot } from "@/lib/cellar-recipe-wastage";
import { draughtWastageMl, UK_PINT_ML } from "@/lib/cellar-draught-wastage";
import { softDrinkWastageUnits, softDrinkWastageStockQuantity } from "@/lib/cellar-soft-drink-wastage";
import { formatQuantity } from "@/lib/cellar-utils";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CalendarDays, CheckCircle2, Clock3, Download, Droplets, FileSpreadsheet, PackagePlus, Plus, Wine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ProductCategorySelectOptions, { getProductCategorySelectItems } from "@/components/cellar-book/ProductCategorySelectOptions";
import { Textarea } from "@/components/ui/textarea";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { dateLabel, downloadCsv, money, siteName } from "@/lib/cellar-utils";
import { downloadWastageReportPdf } from "@/lib/cellar-wastage-report";
import { downloadCellarCleaningReportPdf } from "@/lib/cellar-cleaning-report";
import { productLabel, productUnitLabel, type Product } from "@/lib/cellar-data";
import type { CleaningRecord, WastageRecord } from "@/lib/cellar-operations";
import { toast } from "sonner";

type Period = "day" | "week" | "month";
type View = "wastage" | "cleaning";
const periods: { id: Period; label: string }[] = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "month", label: "Monthly" },
];

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

function periodStart(period: Period, today: string) {
  const date = new Date(`${today}T00:00:00`);
  if (period === "week") date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  if (period === "month") date.setDate(1);
  return dateKey(date);
}

function emptyWastageForm(siteId: string, today: string) {
  return { date: today, siteId, lines: [{ productId: "", quantity: "", unit: "" }] as Array<{ productId: string; quantity: string; unit: string; search?: string }>, recordedBy: "", notes: "" };
}

function emptyCleaningForm(siteId: string, today: string, time: string) {
  return { date: today, time, siteId, linePints: {} as Record<string, string>, method: "", cleanedBy: "", checkedBy: "", nextDueDate: "", notes: "" };
}

const MILLILITRES_PER_PINT = 568;

function productPackVolumeMl(product: Product) {
  const match = product.pack.match(/(\d+(?:\.\d+)?)\s*(ml|cl|l|litres?|liters?|gallons?)\b/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multiplier = unit === "ml" ? 1 : unit === "cl" ? 10 : unit.startsWith("gallon") ? 4546.09 : 1000;
  const packCount = product.pack.match(/[×x]\s*(\d+(?:\.\d+)?)/i);
  return amount * multiplier * (packCount ? Number(packCount[1]) : 1);
}

function wastageValue(record: WastageRecord, product: Product | undefined, products: Product[]) {
  if (record.recipeWastage) return record.recipeWastage.estimatedCost;
  if (!product) return 0;
  if (product.category === "Soft Drinks" && ["each", "ml", "ml poured"].includes(record.unit)) {
    const stockQuantity = softDrinkWastageStockQuantity(product, record.quantity, record.unit, record.postMixWaterParts);
    return stockQuantity === null ? 0 : product.cost * stockQuantity;
  }
  if (product.category === "Draught" && record.unit === "ml") return draughtWastageEstimate(product, products, record.quantity) ?? 0;
  if (record.unit !== "ml") return product.cost * record.quantity;
  const packVolume = productPackVolumeMl(product);
  return packVolume ? product.cost * record.quantity / packVolume : 0;
}

function compactNumber(value: number, maximumFractionDigits = 0) {
  void maximumFractionDigits;
  return formatQuantity(value);
}

interface CleaningGroup {
  key: string;
  siteId: string;
  productId: string;
  lineName: string;
  records: CleaningRecord[];
  amountMl: number;
}

function groupCleaningRecords(records: CleaningRecord[]): CleaningGroup[] {
  const groups = new Map<string, CleaningGroup>();
  for (const record of records) {
    const key = JSON.stringify([record.siteId, record.productId || record.lineName]);
    const existing = groups.get(key);
    if (existing) {
      existing.records.push(record);
      existing.amountMl += record.amountMl ?? 0;
    } else {
      groups.set(key, {
        key,
        siteId: record.siteId,
        productId: record.productId,
        lineName: record.lineName,
        records: [record],
        amountMl: record.amountMl ?? 0,
      });
    }
  }
  return [...groups.values()];
}

function volumeEquivalent(category: Product["category"], millilitres: number) {
  if (category === "Draught") return `${(millilitres / UK_PINT_ML).toFixed(2)} UK pints`;
  if (category === "Spirits") return `${compactNumber(millilitres / 25)} shots (25 ml each)`;
  return "";
}

function wastageQuantityLabel(quantity: number, unit: string, product: Product | undefined) {
  const spiritLabel = spiritWastageQuantityLabel(quantity, unit, product);
  if (spiritLabel) return spiritLabel;
  if (product?.category === "Soft Drinks") return `${compactNumber(quantity, 2)} ${unit === "each" ? "bottles/cans" : unit === "ml poured" ? "ml finished drink" : unit === "ml" && product.unit === "litre" ? "ml of syrup" : unit}`;
  if (unit === "ml" && product && product.category !== "Cocktail mixes") {
    return `${compactNumber(quantity)} ml · ${volumeEquivalent(product.category, quantity)}`;
  }
  return `${compactNumber(quantity, 2)} ${unit}`;
}

export default function WastageView() {
  const { data, siteId, canDo, ready: cellarReady, allowedSiteIds, operations: store, setOperations: setStore, recordWastage, memberName } = useCellarBook();
  const [view, setView] = useState<View>("wastage");
  const [period, setPeriod] = useState<Period>("day");
  const [today, setToday] = useState("");
  const [timeNow, setTimeNow] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportSiteId, setReportSiteId] = useState("all");
  const [wastageOpen, setWastageOpen] = useState(false);
  const [cleaningOpen, setCleaningOpen] = useState(false);
  const [wastageForm, setWastageForm] = useState(emptyWastageForm("", ""));
  const [cleaningForm, setCleaningForm] = useState(emptyCleaningForm("", "", ""));

  useEffect(() => {
    const now = new Date();
    setToday(dateKey(now));
    setTimeNow(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    setReportFrom(dateKey(new Date(now.getFullYear(), now.getMonth(), 1)));
    setReportTo(dateKey(now));
  }, []);

  useEffect(() => {
    if (!today) return;
    setWastageForm((current) => ({ ...current, date: current.date || today, siteId: current.siteId || (siteId === "group" ? "" : siteId) }));
    setCleaningForm((current) => ({ ...current, date: current.date || today, time: current.time || timeNow, siteId: current.siteId || (siteId === "group" ? "" : siteId) }));
    setReportSiteId(siteId === "group" ? "all" : siteId);
  }, [siteId, timeNow, today]);

  const entrySiteId = wastageForm.siteId || (siteId !== "group" ? siteId : "");
  const pubWastageProducts = productsForWastageEntry(data, entrySiteId);
  const pickerProducts = wastagePickerProducts(pubWastageProducts);
  const wastageOptionLabel = (item: Product) => item.category === "Draught" ? `${productLabel(item)} · ml or UK pints · estimated cost` : `${productLabel(item)} · ${item.pack} · ${item.recipeId ? "full pour/deal + mixers" : item.category === "Soft Drinks" ? item.unit === "litre" ? "ml finished drink" : "each or ml" : item.category === "Spirits" ? "ml" : `per ${item.unit}`}`;
  const visibleSites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const visibleSiteIds = siteId === "group" ? allowedSiteIds : [siteId];
  const selectedSite = visibleSites.find((site) => site.id === siteId);
  const periodFrom = today ? periodStart(period, today) : "";
  const visibleWastage = useMemo(() => store.wastage.filter((record) => visibleSiteIds.includes(record.siteId) && record.date >= periodFrom && record.date <= today).sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`)), [store.wastage, visibleSiteIds, periodFrom, today]);
  const monthlyWastageGroups = useMemo(() => {
    const groups = new Map<string, { siteId: string; productId: string; itemName: string; unit: string; quantity: number; records: WastageRecord[]; estimatedValue: number }>();
    for (const record of visibleWastage) {
      const key = wastageGroupKey(record, data.products);
      const existing = groups.get(key);
      const product = data.products.find((item) => item.id === record.productId);
      if (existing) {
        existing.quantity += record.quantity;
        existing.records.push(record);
        existing.estimatedValue += wastageValue(record, product, productsForPubWastage(data, record.siteId));
      } else {
        groups.set(key, {
          siteId: record.siteId,
          productId: record.productId,
          itemName: wastageDisplayName(record, data.products),
          unit: record.unit,
          quantity: record.quantity,
          records: [record],
          estimatedValue: wastageValue(record, product, productsForPubWastage(data, record.siteId)),
        });
      }
    }
    return [...groups.entries()].map(([key, group]) => ({ key, ...group }));
  }, [data, visibleWastage]);
  const reportSiteIds = reportSiteId === "all" ? visibleSiteIds : visibleSiteIds.includes(reportSiteId) ? [reportSiteId] : [];
  const reportWastage = useMemo(() => store.wastage.filter((record) => reportSiteIds.includes(record.siteId) && (!reportFrom || record.date >= reportFrom) && (!reportTo || record.date <= reportTo)).sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`)), [store.wastage, reportSiteIds, reportFrom, reportTo]);
  const reportCleaning = useMemo(() => store.cleaning.filter((record) => reportSiteIds.includes(record.siteId) && (!reportFrom || record.date >= reportFrom) && (!reportTo || record.date <= reportTo)).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)), [store.cleaning, reportSiteIds, reportFrom, reportTo]);
  const reportCleaningGroups = useMemo(() => groupCleaningRecords(reportCleaning), [reportCleaning]);
  const cleaningReportRows = useMemo(() => reportCleaningGroups.map((group) => {
    const newestRecord = group.records[0];
    const oldestRecord = group.records[group.records.length - 1];
    const dateRange = oldestRecord.date === newestRecord.date
      ? displayDate(newestRecord.date)
      : `${displayDate(oldestRecord.date)}–${displayDate(newestRecord.date)}`;
    return {
      dateRange,
      site: siteName(group.siteId, data.sites),
      line: group.lineName,
      cleanCount: group.records.length,
      amountMl: group.amountMl,
      methods: [...new Set(group.records.map((record) => record.method).filter(Boolean))].join(", "),
      cleanedBy: [...new Set(group.records.map((record) => record.cleanedBy).filter(Boolean))].join(", "),
      checkedBy: [...new Set(group.records.map((record) => record.checkedBy).filter(Boolean))].join(", "),
      nextDueDate: newestRecord.nextDueDate,
      notes: [...new Set(group.records.map((record) => record.notes).filter(Boolean))].join(" · "),
    };
  }), [data.sites, reportCleaningGroups]);
  const reportRows = (() => {
    const groups = new Map<string, { siteId: string; productId: string; itemName: string; unit: string; quantity: number; records: WastageRecord[]; estimatedValue: number }>();
    for (const record of reportWastage) {
      const key = wastageGroupKey(record, data.products);
      const existing = groups.get(key);
      const product = data.products.find((item) => item.id === record.productId);
      if (existing) {
        existing.quantity += record.quantity;
        existing.records.push(record);
        existing.estimatedValue += wastageValue(record, product, productsForPubWastage(data, record.siteId));
      } else {
        groups.set(key, {
          siteId: record.siteId,
          productId: record.productId,
          itemName: wastageDisplayName(record, data.products),
          unit: record.unit,
          quantity: record.quantity,
          records: [record],
          estimatedValue: wastageValue(record, product, productsForPubWastage(data, record.siteId)),
        });
      }
    }
    return sortWastageReportRows([...groups.values()].map((group) => {
      const product = data.products.find((item) => item.id === group.productId);
      const newestRecord = group.records[0];
      const oldestRecord = group.records[group.records.length - 1];
      const dateRange = oldestRecord.date === newestRecord.date
        ? displayDate(newestRecord.date)
        : `${displayDate(oldestRecord.date)}–${displayDate(newestRecord.date)}`;
      const entryDetails = group.records.map((record) => [
        displayDate(record.date),
        wastageQuantityLabel(record.quantity, record.unit, product),
        record.reason ? `Legacy reason: ${record.reason}` : "",
        record.recordedBy,
        record.notes,
      ].filter(Boolean).join(" · ")).join("\n");
      return {
        dateRange,
        entryCount: group.records.length,
        entryDetails,
        category: wastageCategory(product),
        itemName: group.itemName,
        siteName: siteName(group.siteId, data.sites),
        quantityLabel: wastageQuantityLabel(group.quantity, group.unit, product),
        estimatedValue: group.estimatedValue,
      };
    }));
  })();
  const reportTransfers = wastageTransferRows({ transfers: data.transfers, products: data.products, sites: data.sites, allowedSiteIds, selectedSiteIds: reportSiteIds, fromDate: reportFrom, toDate: reportTo, showPrices: canDo("view-prices") });
  const transferEstimatedTotal = reportTransfers.reduce((total, row) => total + (row.estimatedCost ?? 0), 0);
  const reportEstimatedTotal = reportRows.reduce((total, row) => total + row.estimatedValue, 0);
  const invalidReportRange = Boolean(reportFrom && reportTo && reportFrom > reportTo);
  const reportScopeName = reportSiteId === "all"
    ? reportSiteIds.length === 1 ? siteName(reportSiteIds[0], data.sites) : "All permitted pubs"
    : siteName(reportSiteId, data.sites);
  const visibleCleaning = useMemo(() => store.cleaning.filter((record) => visibleSiteIds.includes(record.siteId) && record.date >= periodFrom && record.date <= today).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)), [store.cleaning, visibleSiteIds, periodFrom, today]);
  const monthlyCleaningGroups = useMemo(() => groupCleaningRecords(visibleCleaning), [visibleCleaning]);
  const wastageTrend = useMemo(() => {
    if (!today) return [];
    const currentMonday = new Date(`${today}T00:00:00`);
    currentMonday.setDate(currentMonday.getDate() - ((currentMonday.getDay() + 6) % 7));
    return Array.from({ length: 8 }, (_, index) => {
      const start = new Date(currentMonday);
      start.setDate(start.getDate() - ((7 - index) * 7));
      const weekStart = dateKey(start);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const weekEnd = dateKey(end);
      const entries = store.wastage.filter((record) => visibleSiteIds.includes(record.siteId) && record.date >= weekStart && record.date < weekEnd && record.date <= today);
      const estimatedValue = entries.reduce((sum, record) => sum + wastageValue(record, data.products.find((product) => product.id === record.productId), productsForPubWastage(data, record.siteId)), 0);
      return { weekStart, entries: entries.length, estimatedValue };
    });
  }, [data, store.wastage, today, visibleSiteIds]);
  const estimatedLoss = visibleWastage.reduce((total, record) => total + wastageValue(record, data.products.find((product) => product.id === record.productId), productsForPubWastage(data, record.siteId)), 0);
  const canRecord = canDo("record-wastage");
  const canAddProducts = canDo("edit");
  const canClean = canDo("record-cleaning");
  const cleaningSiteId = cleaningForm.siteId || (siteId !== "group" ? siteId : "");
  const cleaningSite = data.sites.find((site) => site.id === cleaningSiteId);
  const cleaningProducts = cleaningSiteId ? productsForPubDraught(data.products, data.suppliers, cleaningSiteId)
    .sort((a, b) => productLabel(a).localeCompare(productLabel(b), "en-GB", { numeric: true }) || a.pack.localeCompare(b.pack)) : [];
  const selectedCleaningProducts = cleaningProducts.filter((product) => Object.hasOwn(cleaningForm.linePints, product.id));
  const defaultCleaningPints = (productId: string) => cleaningSite?.draughtLines?.find((line) => line.productId === productId)?.cleaningPints ?? 3;

  const updateWastageLine = (index: number, field: "productId" | "quantity" | "unit" | "search", value: string) => {
    setWastageForm((current) => ({
      ...current,
      lines: current.lines.map((line, lineIndex) => lineIndex === index
        ? { ...line, [field]: value, ...(field === "productId" ? { quantity: data.products.some((product) => product.id === value && product.recipeId) ? "1" : "", unit: "" } : field === "unit" ? { quantity: "" } : {}) }
        : line),
    }));
  };

  const openCleaningDialog = () => {
    const selectedSiteId = siteId !== "group" ? siteId : cleaningForm.siteId;
    setCleaningForm((current) => ({ ...current, siteId: selectedSiteId, linePints: {} }));
    setCleaningOpen(true);
  };

  const addWastage = () => {
    const chosenSiteId = wastageForm.siteId || (siteId !== "group" ? siteId : "");
    if (!chosenSiteId || !wastageForm.date || !(wastageForm.recordedBy.trim() || memberName)) {
      toast.error("Add a pub, date and name before saving.");
      return;
    }
    const records: WastageRecord[] = [];
    for (const line of wastageForm.lines) {
      const product = pubWastageProducts.find((item) => item.id === line.productId);
      const enteredQuantity = Number(line.quantity);
      const entryUnit = product?.recipeId ? "pour" : product?.category === "Soft Drinks" ? line.unit || softDrinkWastageUnits(product)[0] : product?.category === "Draught" ? line.unit || "ml" : product?.category === "Spirits" ? "ml" : product ? productUnitLabel(product) : "";
      const measuredByVolume = entryUnit === "ml" || entryUnit === "ml poured";
      const quantity = product?.category === "Draught" ? draughtWastageMl(enteredQuantity, entryUnit) ?? NaN : measuredByVolume ? Math.round(enteredQuantity) : enteredQuantity;
      if (!product || !Number.isFinite(quantity) || quantity <= 0) {
        toast.error("Choose an item and enter a positive quantity for every row.");
        return;
      }
      if (product.category === "Soft Drinks" && softDrinkWastageStockQuantity(product, quantity, entryUnit) === null) {
        toast.error("Check soft-drink packaging", { description: "Each needs a whole number of containers; ml needs the saved container volume and case size. Post-mix needs its syrup-to-water ratio configured and uses ml of finished drink." });
        return;
      }
      records.push({
        id: crypto.randomUUID(),
        date: wastageForm.date,
        siteId: chosenSiteId,
        productId: product.id,
        itemName: productLabel(product),
        quantity,
        unit: product.category === "Draught" ? "ml" : entryUnit,
        ...(entryUnit === "ml poured" ? { postMixWaterParts: product.postMixWaterParts } : {}),
        recordedBy: memberName || wastageForm.recordedBy.trim(),
        notes: wastageForm.notes.trim(),
      });
    }
    const error = recordWastage(records);
    if (error) { toast.error(error); return; }
    setWastageOpen(false);
    setWastageForm(emptyWastageForm(siteId === "group" ? "" : siteId, today));
    toast.success(`${records.length} wastage ${records.length === 1 ? "item" : "items"} queued to save.`, { description: "Wait for Saved. Configured recipe wastage deducts prepared premix and its mixers together." });
  };

  const addCleaning = () => {
    const chosenSiteId = cleaningSiteId;
    if (!chosenSiteId || !selectedCleaningProducts.length || !cleaningForm.date || !cleaningForm.time || !cleaningForm.method.trim() || !cleaningForm.cleanedBy.trim()) {
      toast.error("Choose a pub, select at least one draught product, then add the cleaning details.");
      return;
    }
    const invalidLine = selectedCleaningProducts.find((product) => {
      const pints = Number(cleaningForm.linePints[product.id]);
      return !Number.isFinite(pints) || pints <= 0;
    });
    if (invalidLine) {
      toast.error(`Enter a positive pint amount for ${productLabel(invalidLine)}.`);
      return;
    }
    const records = selectedCleaningProducts.map((product): CleaningRecord => {
      const pints = Number(cleaningForm.linePints[product.id]);
      return {
        id: crypto.randomUUID(),
        date: cleaningForm.date,
        time: cleaningForm.time,
        siteId: chosenSiteId,
        productId: product.id,
        lineName: productLabel(product),
        amountMl: Math.round(pints * MILLILITRES_PER_PINT),
        method: cleaningForm.method.trim(),
        cleanedBy: cleaningForm.cleanedBy.trim(),
        checkedBy: cleaningForm.checkedBy.trim(),
        nextDueDate: cleaningForm.nextDueDate,
        notes: cleaningForm.notes.trim(),
      };
    });
    setStore((current) => ({ ...current, cleaning: [...records, ...current.cleaning] }));
    setCleaningOpen(false);
    setCleaningForm(emptyCleaningForm(siteId === "group" ? "" : siteId, today, timeNow));
    toast.success(`${records.length} line-cleaning ${records.length === 1 ? "record" : "records"} queued to save. Wait for Saved.`);
  };

  const periodLabel = period === "day" ? "today" : period === "week" ? "this week" : "this month";
  const dueLabel = (date: string) => {
    if (!date) return "No due date";
    if (date < today) return "Overdue";
    if (date === today) return "Due today";
    return `Due ${displayDate(date)}`;
  };
  const exportWastageCsv = () => {
    const headers = ["Category", "Date range", "Pub", "Stock item", "Total quantity (spirits: 25 ml per shot)", "Entries", "Entry details"];
    if (canDo("view-prices")) headers.push("Estimated stock value (draught: average current cost per litre across active sizes)");
    downloadCsv("cellarbook-wastage-report.csv", [headers, ...reportRows.map((row) => [row.category, row.dateRange, row.siteName, row.itemName, row.quantityLabel, row.entryCount, row.entryDetails, ...(canDo("view-prices") ? [row.estimatedValue.toFixed(2)] : [])]), ...wastageTransferCsv(reportTransfers, canDo("view-prices"))]);
  };
  const exportWastagePdf = () => {
    downloadWastageReportPdf({ rows: reportRows, transfers: reportTransfers, fromDate: reportFrom, toDate: reportTo, scopeName: reportScopeName, showPrices: canDo("view-prices"), estimatedTotal: reportEstimatedTotal });
  };
  const exportCleaningCsv = () => downloadCsv("cellarbook-line-cleaning-report.csv", [
    ["Date range", "Pub", "Line", "Number of cleans", "Total draw-off (pints)", "Methods / solutions", "Cleaned by", "Checked by", "Next due", "Notes"],
    ...cleaningReportRows.map((row) => [row.dateRange, row.site, row.line, row.cleanCount, compactNumber(row.amountMl / MILLILITRES_PER_PINT, 2), row.methods, row.cleanedBy, row.checkedBy, row.nextDueDate ? dateLabel(row.nextDueDate) : "", row.notes]),
  ]);
  const exportCleaningPdf = () => downloadCellarCleaningReportPdf({
    rows: cleaningReportRows,
    fromDate: reportFrom,
    toDate: reportTo,
    scopeName: reportScopeName,
  });

  return (
    <div className="space-y-5">
      <WastageSyncPanel />
      <PendingTransfersPanel />
      <section className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Daily cellar records</p>
          <h2 className="mt-1 font-heading text-3xl tracking-tight">Keep the small losses visible.</h2><p className="mt-2 text-xs text-muted-foreground">Wastage older than two calendar months is permanently cleared on workspace access or save, without reversing stock. Export reports before expiry.</p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Log wastage by pub and item, and keep a dated record of every draught line clean.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canAddProducts && <Link href="/products" className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted"><PackagePlus size={15} /> Add stock item</Link>}
          {canRecord && <Button className="gap-2" onClick={() => setWastageOpen(true)}><Plus size={15} /> Record wastage</Button>}
        </div>
      </section>

      <section aria-label="Record type" className="flex flex-wrap gap-2">
        <Button variant={view === "wastage" ? "default" : "outline"} aria-pressed={view === "wastage"} onClick={() => setView("wastage")} className="gap-2"><Wine size={15} /> Wastage</Button>
        <Button variant={view === "cleaning" ? "default" : "outline"} aria-pressed={view === "cleaning"} onClick={() => setView("cleaning")} className="gap-2"><Droplets size={15} /> Line cleaning</Button>
      </section>

      <section className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold">{selectedSite ? `${selectedSite.name} · ${selectedSite.town}` : "All permitted pubs"}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{view === "wastage" ? `Wastage recorded ${periodLabel}` : `Cleaning records ${periodLabel}`}</p>
        </div>
        <div role="tablist" aria-label="Record period" className="flex gap-1 rounded-md border border-border bg-background p-1">
          {periods.map((item) => <Button key={item.id} role="tab" aria-selected={period === item.id} variant={period === item.id ? "secondary" : "ghost"} size="sm" className="h-8 px-3" onClick={() => setPeriod(item.id)}>{item.label}</Button>)}
        </div>
      </section>

      {view === "wastage" ? (
        <>
          <section className="grid gap-3 sm:grid-cols-2">
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Entries {periodLabel}</p><p className="mt-1 font-heading text-3xl tabular-nums">{formatQuantity(visibleWastage.length)}</p><p className="mt-1 text-xs text-muted-foreground">Each entry stays attached to its pub and stock item.</p></article>
            {canDo("view-prices") && <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Estimated stock value</p><p className="mt-1 font-heading text-3xl tabular-nums">{money(estimatedLoss)}</p><p className="mt-1 text-xs text-muted-foreground">Volume losses use the product pack size; other stock uses its catalogue unit.</p></article>}
          </section>
          <section className="rounded-md border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Downloadable report</p><h3 className="mt-1 font-heading text-2xl">Pull a wastage report</h3><p className="mt-1 text-sm text-muted-foreground">Choose a pub and date range. Products are grouped by category; spirits show 25 ml shots (50 ml = 2 shots). Downloads include wastage totals and a separate transfer section showing where stock went. Draught sizes combine by name/type; draught values estimate the average current cost per litre across active sizes. Transfers are not added to wastage.</p></div>
              <div className="rounded-sm bg-secondary px-3 py-2 text-sm font-semibold tabular-nums">{formatQuantity(reportRows.length)} product {reportRows.length === 1 ? "total" : "totals"} · {formatQuantity(reportWastage.length)} {reportWastage.length === 1 ? "entry" : "entries"}{canDo("view-prices") && <span className="ml-2 text-muted-foreground">· {money(reportEstimatedTotal)}</span>}</div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5"><Label htmlFor="wastage-report-from">From</Label><Input id="wastage-report-from" type="date" value={reportFrom} max={reportTo || undefined} onChange={(event) => setReportFrom(event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="wastage-report-to">To</Label><Input id="wastage-report-to" type="date" value={reportTo} min={reportFrom || undefined} onChange={(event) => setReportTo(event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="wastage-report-pub">Pub</Label><Select value={reportSiteId} onValueChange={(value) => value && setReportSiteId(value)}><SelectTrigger id="wastage-report-pub" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All visible pubs</SelectItem>{visibleSiteIds.map((id) => { const site = data.sites.find((item) => item.id === id); return site ? <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem> : null; })}</SelectContent></Select></div>
              <div className="flex items-end gap-2"><Button variant="outline" className="min-w-0 flex-1 gap-2" onClick={exportWastageCsv} disabled={(!reportRows.length && !reportTransfers.length) || invalidReportRange}><FileSpreadsheet size={15} /> CSV</Button><Button className="min-w-0 flex-1 gap-2" onClick={exportWastagePdf} disabled={(!reportRows.length && !reportTransfers.length) || invalidReportRange}><Download size={15} /> PDF</Button></div>
            </div>
            <div className="mt-4 border-t border-border pt-4" aria-label="Stock transfers on wastage sheet">
              <h4 className="text-sm font-semibold">Stock transfers · {formatQuantity(reportTransfers.length)}</h4>
              <p className="mt-1 text-xs text-muted-foreground">Incoming, outgoing and internal kitchen movements for the selected pub and dates. Transfers stay separate from wastage.{canDo("view-prices") && " Costs are estimates at current catalogue prices, not historical transfer-time costs."}</p>
              {canDo("view-prices") && <p className="mt-2 text-sm font-medium">Estimated transfer cost: {money(transferEstimatedTotal)}{reportTransfers.some((row) => row.estimatedCost === null) && " + unavailable costs"}</p>}
              {!reportTransfers.length ? <p className="mt-3 text-xs text-muted-foreground">No transfers in this range.</p> : <div className="mt-3 divide-y divide-border">{reportTransfers.map((row) => <article key={row.id} className="space-y-1 py-3 text-xs">
                <p className="break-words font-semibold">{row.itemName} · {row.quantityLabel}</p>
                <p>{row.status}</p><p className="break-words">From: {row.from}</p><p className="break-words">Destination: {row.to}</p>
                <p className="break-words text-muted-foreground">{dateLabel(row.date)} · {row.transferredBy}{row.notes ? ` · ${row.notes}` : ""}</p>
                {canDo("view-prices") && <p>Estimated cost: {row.estimatedCost === null ? "Unavailable" : money(row.estimatedCost)}</p>}
              </article>)}</div>}
            </div>
            {invalidReportRange && <p className="mt-2 text-xs text-destructive">The end date must be on or after the start date.</p>}
          </section>
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-start gap-3 border-b border-border px-4 py-3 sm:px-5"><span className="grid size-9 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><Activity size={17} /></span><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Eight-week picture</p><h3 className="mt-0.5 font-heading text-2xl">Wastage trend</h3><p className="mt-1 text-xs text-muted-foreground">Weekly entry counts show whether recorded losses are rising. Different stock units aren’t added together.</p></div></div>
            {wastageTrend.some((week) => week.entries > 0) ? <div className="px-4 py-4 sm:px-5">
              <div role="img" aria-label={`Wastage entries by week: ${wastageTrend.map((week) => `${new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit" }).format(new Date(`${week.weekStart}T00:00:00`))}, ${week.entries} ${week.entries === 1 ? "entry" : "entries"}`).join("; ")}`} className="w-full">
                <svg viewBox="0 0 720 170" className="h-40 w-full overflow-visible text-primary" preserveAspectRatio="none" aria-hidden="true">
                  {[0, 0.5, 1].map((ratio) => <line key={ratio} x1="32" x2="700" y1={20 + ratio * 112} y2={20 + ratio * 112} stroke="currentColor" strokeOpacity="0.13" strokeWidth="1" />)}
                  <polyline points={wastageTrend.map((week, index) => {
                    const x = 36 + (index * 660) / (wastageTrend.length - 1);
                    const maxEntries = Math.max(1, ...wastageTrend.map((item) => item.entries));
                    const y = 132 - (week.entries / maxEntries) * 100;
                    return `${x},${y}`;
                  }).join(" ")} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  {wastageTrend.map((week, index) => {
                    const x = 36 + (index * 660) / (wastageTrend.length - 1);
                    const maxEntries = Math.max(1, ...wastageTrend.map((item) => item.entries));
                    const y = 132 - (week.entries / maxEntries) * 100;
                    return <circle key={week.weekStart} cx={x} cy={y} r="4.5" fill="currentColor"><title>{`${displayDate(week.weekStart)}: ${week.entries} ${week.entries === 1 ? "entry" : "entries"}`}</title></circle>;
                  })}
                </svg>
              </div>
              <div className="grid grid-cols-4 gap-2 border-t border-border pt-3 sm:grid-cols-8">{wastageTrend.map((week) => <div key={week.weekStart} className="min-w-0 text-center"><p className="text-[10px] tabular-nums text-muted-foreground">{new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit" }).format(new Date(`${week.weekStart}T00:00:00`))}</p><p className="mt-1 truncate text-xs font-semibold tabular-nums">{formatQuantity(week.entries)} {week.entries === 1 ? "entry" : "entries"}</p>{canDo("view-prices") && <p className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground">{money(week.estimatedValue)}</p>}</div>)}</div>
            </div> : <div className="px-4 py-8 text-center sm:px-5"><p className="text-sm font-semibold">No wastage logged in these eight weeks</p><p className="mt-1 text-xs text-muted-foreground">Record losses as they happen and the weekly trend will build here.</p></div>}
          </section>
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Wastage register</p><h3 className="mt-1 font-heading text-2xl">{period === "month" ? <>{formatQuantity(monthlyWastageGroups.length)} {monthlyWastageGroups.length === 1 ? "stock item" : "stock items"} · {formatQuantity(visibleWastage.length)} {visibleWastage.length === 1 ? "entry" : "entries"}</> : <>{formatQuantity(visibleWastage.length)} {visibleWastage.length === 1 ? "entry" : "entries"}</>}</h3></div>{canRecord && <Button variant="outline" size="sm" className="gap-2" onClick={() => setWastageOpen(true)}><Plus size={14} /> Add entry</Button>}</div>
            {period === "month" && visibleWastage.length > 0 && <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground sm:px-5">Repeated stock items and draught sizes of the same name/type are combined within each pub. Expand an item to see each saved entry; downloads use the same grouped totals.</p>}
            {visibleWastage.length ? period === "month" ? <div className="divide-y divide-border">{monthlyWastageGroups.map((group) => {
              const product = data.products.find((item) => item.id === group.productId);
              const newestDate = group.records[0]?.date ?? "";
              const oldestDate = group.records[group.records.length - 1]?.date ?? "";
              return <article key={group.key} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:px-5"><div className="min-w-0"><p className="truncate text-sm font-semibold">{group.itemName}</p><p className="mt-1 text-xs text-muted-foreground">{siteName(group.siteId, data.sites)} · {formatQuantity(group.records.length)} {group.records.length === 1 ? "entry" : "entries"} · {oldestDate === newestDate ? displayDate(newestDate) : `${displayDate(oldestDate)}–${displayDate(newestDate)}`}</p><details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-primary">View individual entries</summary><div className="mt-2 divide-y divide-border rounded-sm border border-border">{group.records.map((record) => <div key={record.id} className="grid gap-1 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"><div className="min-w-0"><p className="text-xs font-medium">{displayDate(record.date)}{record.reason ? ` · ${record.reason}` : ""} · {record.recordedBy}</p>{record.notes && <p className="mt-1 break-words text-xs text-muted-foreground">{record.notes}</p>}</div><p className="rounded-sm bg-secondary px-3 py-2 text-base font-bold tabular-nums text-foreground sm:text-right">{wastageQuantityLabel(record.quantity, record.unit, product)}</p></div>)}</div></details></div><div className="sm:text-right"><p className="rounded-sm bg-secondary px-3 py-2 text-lg font-bold tabular-nums text-foreground">{wastageQuantityLabel(group.quantity, group.unit, product)}</p>{canDo("view-prices") && <p className="mt-1 text-xs text-muted-foreground">{money(group.estimatedValue)} estimated</p>}</div></article>;
            })}</div> : <div className="divide-y divide-border">{visibleWastage.map((record) => {
              const product = data.products.find((item) => item.id === record.productId);
              return <article key={record.id} className="grid gap-2 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-center sm:px-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold">{wastageDisplayName(record, data.products)}</p>{record.reason && <span className="rounded-sm bg-accent px-2 py-0.5 text-[10px] font-medium text-accent-foreground">{record.reason}</span>}</div><p className="mt-1 text-xs text-muted-foreground">{siteName(record.siteId, data.sites)} · {displayDate(record.date)} · {record.recordedBy}</p>{record.notes && <p className="mt-2 text-sm text-muted-foreground">{record.notes}</p>}</div><p className="rounded-sm bg-secondary px-3 py-2 text-lg font-bold tabular-nums text-foreground sm:text-right">{wastageQuantityLabel(record.quantity, record.unit, product)}</p></article>;
            })}</div> : <div className="grid min-h-52 place-items-center px-5 py-8 text-center"><div className="max-w-sm"><span className="mx-auto grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><AlertTriangle size={18} /></span><p className="mt-3 font-heading text-2xl">No wastage recorded {periodLabel}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">When something is spilled, expired or written off, add it here to keep the pub’s stock picture honest.</p>{canRecord && <Button className="mt-4 gap-2" onClick={() => setWastageOpen(true)}><Plus size={15} /> Record wastage</Button>}</div></div>}
          </section>
        </>
      ) : (
        <>
          <section className="grid gap-5 sm:grid-cols-2">
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Lines cleaned {periodLabel}</p><p className="mt-1 font-heading text-3xl tabular-nums">{formatQuantity(visibleCleaning.length)}</p><p className="mt-1 text-xs text-muted-foreground">A timestamped record for each draught line.</p></article>
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Next clean due</p><p className="mt-1 flex items-center gap-2 font-heading text-2xl">{visibleCleaning.find((record) => record.nextDueDate)?.nextDueDate ? displayDate(visibleCleaning.filter((record) => record.nextDueDate).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))[0]?.nextDueDate ?? "") : "Not scheduled"}</p><p className="mt-1 text-xs text-muted-foreground">Set a due date when you save a cleaning record.</p></article>
          </section>
          <section className="rounded-md border border-border bg-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Downloadable report</p><h3 className="mt-1 font-heading text-2xl">Pull a line-cleaning report</h3><p className="mt-1 text-sm text-muted-foreground">Filter by pub and date range, then download one total per product and pub, with the clean count and staff details.</p></div>
              <div className="rounded-sm bg-secondary px-3 py-2 text-sm font-semibold tabular-nums">{formatQuantity(reportCleaningGroups.length)} {reportCleaningGroups.length === 1 ? "product total" : "product totals"} · {formatQuantity(reportCleaning.length)} {reportCleaning.length === 1 ? "clean" : "cleans"}</div>
            </div>
            <div className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1.5"><Label htmlFor="cleaning-report-from">From</Label><Input id="cleaning-report-from" type="date" value={reportFrom} max={reportTo || undefined} onChange={(event) => setReportFrom(event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="cleaning-report-to">To</Label><Input id="cleaning-report-to" type="date" value={reportTo} min={reportFrom || undefined} onChange={(event) => setReportTo(event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="cleaning-report-pub">Pub</Label><Select value={reportSiteId} onValueChange={(value) => value && setReportSiteId(value)}><SelectTrigger id="cleaning-report-pub" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All visible pubs</SelectItem>{visibleSiteIds.map((id) => { const site = data.sites.find((item) => item.id === id); return site ? <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem> : null; })}</SelectContent></Select></div>
              <div className="flex items-end gap-2"><Button variant="outline" className="min-w-0 flex-1 gap-2" onClick={exportCleaningCsv} disabled={!reportCleaning.length || invalidReportRange}><FileSpreadsheet size={15} /> CSV</Button><Button className="min-w-0 flex-1 gap-2" onClick={exportCleaningPdf} disabled={!reportCleaning.length || invalidReportRange}><Download size={15} /> PDF</Button></div>
            </div>
            {invalidReportRange && <p className="mt-2 text-xs text-destructive">The end date must be on or after the start date.</p>}
          </section>
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Line-cleaning register</p><h3 className="mt-1 font-heading text-2xl">{period === "month" ? <>{formatQuantity(monthlyCleaningGroups.length)} {monthlyCleaningGroups.length === 1 ? "product" : "products"} · {formatQuantity(visibleCleaning.length)} {visibleCleaning.length === 1 ? "clean" : "cleans"}</> : <>{formatQuantity(visibleCleaning.length)} {visibleCleaning.length === 1 ? "record" : "records"}</>}</h3></div>{canClean && <Button variant="outline" size="sm" className="gap-2" onClick={openCleaningDialog}><Plus size={14} /> Log a clean</Button>}</div>
            {period === "month" && visibleCleaning.length > 0 && <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground sm:px-5">Repeated products are combined within each pub. Expand a product to review every clean; downloaded reports show the same grouped totals.</p>}
            {visibleCleaning.length ? period === "month" ? <div className="divide-y divide-border">{monthlyCleaningGroups.map((group) => {
              const newestRecord = group.records[0];
              const oldestRecord = group.records[group.records.length - 1];
              const status = dueLabel(newestRecord.nextDueDate);
              const overdue = status === "Overdue" || status === "Due today";
              return <article key={group.key} className="grid gap-4 px-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:px-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold">{group.lineName}</p><span className={`rounded-sm px-2 py-0.5 text-[10px] font-medium ${overdue ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"}`}>{status}</span></div><p className="mt-1 text-xs text-muted-foreground">{siteName(group.siteId, data.sites)} · {formatQuantity(group.records.length)} {group.records.length === 1 ? "clean" : "cleans"} · {oldestRecord.date === newestRecord.date ? displayDate(newestRecord.date) : `${displayDate(oldestRecord.date)}–${displayDate(newestRecord.date)}`}</p>{group.amountMl > 0 && <p className="mt-2 text-sm font-semibold tabular-nums">Total draw-off: {compactNumber(group.amountMl / MILLILITRES_PER_PINT, 2)} pints</p>}<details className="mt-3 text-sm"><summary className="cursor-pointer font-medium text-primary">View individual cleans</summary><div className="mt-2 divide-y divide-border rounded-sm border border-border">{group.records.map((record) => <div key={record.id} className="grid gap-4 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"><div className="min-w-0"><p className="text-xs font-medium">{displayDate(record.date)} at {record.time} · cleaned by {record.cleanedBy}{record.checkedBy ? ` · checked by ${record.checkedBy}` : ""}</p><p className="mt-1 text-xs text-muted-foreground">{record.method}{record.nextDueDate ? ` · next due ${displayDate(record.nextDueDate)}` : ""}</p>{record.notes && <p className="mt-1 break-words text-xs text-muted-foreground">{record.notes}</p>}</div>{record.amountMl ? <p className="text-xs font-semibold tabular-nums sm:text-right">{compactNumber(record.amountMl / MILLILITRES_PER_PINT, 2)} pints</p> : null}</div>)}</div></details></div><div className="flex items-center gap-2 text-xs text-muted-foreground sm:justify-end"><span className="grid size-8 place-items-center rounded-full bg-secondary text-primary"><CheckCircle2 size={16} /></span><span className="max-w-40 truncate">{status === "Overdue" ? <span className="text-destructive">Overdue · {displayDate(newestRecord.nextDueDate)}</span> : status}</span></div></article>;
            })}</div> : <div className="divide-y divide-border">{visibleCleaning.map((record) => {
              const status = dueLabel(record.nextDueDate);
              const overdue = status === "Overdue" || status === "Due today";
              return <article key={record.id} className="grid gap-4 px-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold">{record.lineName}</p><span className={`rounded-sm px-2 py-0.5 text-[10px] font-medium ${overdue ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"}`}>{status}</span></div><p className="mt-1 text-xs text-muted-foreground">{siteName(record.siteId, data.sites)} · {displayDate(record.date)} at {record.time} · cleaned by {record.cleanedBy}</p>{record.amountMl && <p className="mt-2 text-xs font-semibold tabular-nums">{compactNumber(record.amountMl / MILLILITRES_PER_PINT, 2)} pints</p>}<p className="mt-2 text-sm">{record.method}{record.checkedBy ? ` · checked by ${record.checkedBy}` : ""}</p>{record.notes && <p className="mt-1 text-sm text-muted-foreground">{record.notes}</p>}</div><div className="flex items-center gap-2 text-xs text-muted-foreground sm:justify-end"><span className="grid size-8 place-items-center rounded-full bg-secondary text-primary"><CheckCircle2 size={16} /></span><span className="max-w-40 truncate">{status === "Overdue" ? <span className="text-destructive">Overdue · {displayDate(record.nextDueDate)}</span> : status}</span></div></article>;
            })}</div> : <div className="grid min-h-52 place-items-center px-5 py-8 text-center"><div className="max-w-sm"><span className="mx-auto grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><Droplets size={18} /></span><p className="mt-3 font-heading text-2xl">No line cleans recorded {periodLabel}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Log the lines, pints drawn off, method and next due date after each cellar clean.</p>{canClean && <Button className="mt-4 gap-2" onClick={openCleaningDialog}><Plus size={15} /> Log a line clean</Button>}</div></div>}
          </section>
        </>
      )}

      {canAddProducts && <p className="text-xs leading-5 text-muted-foreground">Need to record a cocktail mix or another house item? <Link href="/products" className="font-semibold text-primary underline underline-offset-4">Add it to the stock catalogue</Link>, then select it in a wastage entry.</p>}

      <Dialog open={wastageOpen} onOpenChange={setWastageOpen}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl">Record daily wastage</DialogTitle>
            <DialogDescription>Add affected items at this pub. Cocktail and shot recipes use full configured pours: prepared premix plus the mixers in that pour/deal. Draught and spirits are recorded in ml.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="wastage-site">Pub</Label>
              <Select value={wastageForm.siteId || (siteId !== "group" ? siteId : "choose-site")} onValueChange={(value) => value && setWastageForm({ ...wastageForm, siteId: value === "choose-site" ? "" : value, lines: [{ productId: "", quantity: "", unit: "" }] })}>
                <SelectTrigger id="wastage-site" className="w-full"><SelectValue placeholder="Choose a pub" /></SelectTrigger>
                <SelectContent>{siteId === "group" && <SelectItem value="choose-site">Choose a pub</SelectItem>}{visibleSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <section className="space-y-2 sm:col-span-2" aria-label="Wastage items">
              <div className="flex items-center justify-between gap-3">
                <div><Label>Stock items</Label><p className="mt-0.5 text-xs text-muted-foreground">Add a separate quantity for each item. Search all active items in this organisation’s catalogue, regardless of supplier assignments or stocktake exclusions. Recipes need prepared stock at this pub.</p></div>
              </div>
              <p className="text-xs text-muted-foreground">Draught names appear once across keg sizes. Costs are estimates using the average current cost per litre of the active sizes, not a specific keg. Catalogue/stocktake size records and balances remain separate.</p>
              <div className="space-y-2">
                {wastageForm.lines.map((line, index) => {
                  const matches = searchWastageProducts(pickerProducts, data.suppliers, line.search ?? "");
                  // Keep a chosen item visible while searching without changing its quantity.
                  const choices = pickerProducts.filter(item => item.id === line.productId || matches.some(match => match.id === item.id));
                  const product = data.products.find((item) => item.id === line.productId);
                  const entryUnit = product?.recipeId ? "pour" : product?.category === "Soft Drinks" ? line.unit || softDrinkWastageUnits(product)[0] : product?.category === "Draught" ? line.unit || "ml" : product?.category === "Spirits" ? "ml" : product ? productUnitLabel(product) : "";
                  const measuredByVolume = entryUnit === "ml" || entryUnit === "ml poured";
                  const quantity = Number(line.quantity);
                  const recipe = product?.recipeId ? data.cocktailRecipes.find((item) => item.id === product.recipeId) : undefined;
                  const recipePreview = recipe ? recipeWastageSnapshot(recipe, data.products, quantity) : null;
                  const previewMl = product?.category === "Draught" ? draughtWastageMl(quantity, entryUnit) : null;
                  const volumePreview = product?.category === "Draught" && previewMl !== null
                    ? `${compactNumber(previewMl)} ml · ${volumeEquivalent("Draught", previewMl)}`
                    : product && measuredByVolume && quantity > 0
                    ? product.category === "Soft Drinks" ? `${compactNumber(Math.round(quantity))} ml${product.unit === "litre" ? " finished drink" : ""}` : `${compactNumber(Math.round(quantity))} ml · ${volumeEquivalent(product.category, Math.round(quantity))}`
                    : "";
                  return (
                    <div key={index} className="grid gap-2 rounded-md border border-border bg-card p-3 lg:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
                      <div className="min-w-0 space-y-1.5">
                        <Label htmlFor={`wastage-product-${index}`}>Stock item {formatQuantity(index + 1)}</Label>
                        <Label htmlFor={`wastage-search-${index}`} className="text-xs text-muted-foreground">Search items</Label>
                        <Input id={`wastage-search-${index}`} type="search" value={line.search ?? ""} onChange={(event) => updateWastageLine(index, "search", event.target.value)} placeholder="Name, flavour, category, pack or supplier" disabled={!entrySiteId} />
                        {line.search?.trim() && <p role="status" className="text-xs text-muted-foreground">{matches.length ? `${matches.length} matching item${matches.length === 1 ? "" : "s"}. Choose below.` : "No matching items. Clear or change your search."}{line.productId && " Your selected item is kept below."}</p>}
                        <Select value={line.productId || "choose-item"} items={{ "choose-item": "Choose an item", ...getProductCategorySelectItems(choices, wastageOptionLabel) }} onValueChange={(value) => value && updateWastageLine(index, "productId", value === "choose-item" ? "" : value)}>
                          <SelectTrigger id={`wastage-product-${index}`} className="w-full"><SelectValue placeholder="Choose an item" /></SelectTrigger>
                          <SelectContent><SelectItem value="choose-item">Choose an item</SelectItem><ProductCategorySelectOptions products={choices} formatOption={wastageOptionLabel} /></SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`wastage-quantity-${index}`}>{product?.recipeId ? "Full pours / deals wasted" : entryUnit === "pint" ? "Quantity (UK pints)" : entryUnit === "ml poured" ? "Finished drink quantity (ml)" : measuredByVolume ? "Quantity (ml)" : `Quantity (${product ? entryUnit : "stock units"})`}</Label>
                        {product?.category === "Draught" && <Select value={entryUnit} onValueChange={(value) => value && updateWastageLine(index, "unit", value)}><SelectTrigger aria-label={`Wastage unit for ${product.name}`} className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="ml">Millilitres (ml)</SelectItem><SelectItem value="pint">UK pints</SelectItem></SelectContent></Select>}
                        {product?.category === "Soft Drinks" && product.unit === "litre" && <p className="text-xs text-muted-foreground">{typeof product.postMixWaterParts === "number" && product.postMixWaterParts > 0 ? `Ratio 1:${formatQuantity(product.postMixWaterParts)} syrup:water. ${quantity > 0 ? `${formatQuantity(quantity / (1 + product.postMixWaterParts))} ml syrup used.` : "Enter the finished drink volume, including water."}` : "Set this product’s syrup-to-water ratio before recording post-mix wastage."}</p>}
                        {product?.category === "Soft Drinks" && <Select value={entryUnit} onValueChange={(value) => value && updateWastageLine(index, "unit", value)}><SelectTrigger aria-label={`Wastage unit for ${product.name}`} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{softDrinkWastageUnits(product).map((unit) => <SelectItem key={unit} value={unit}>{unit === "each" ? "Each bottle / can" : product.unit === "litre" ? "Finished drink (ml, after ratio)" : "Millilitres (ml)"}</SelectItem>)}</SelectContent></Select>}
                        <Input id={`wastage-quantity-${index}`} type="number" min={product?.recipeId ? "1" : measuredByVolume || product?.category === "Soft Drinks" ? "1" : "0.01"} step={product?.recipeId || measuredByVolume || product?.category === "Soft Drinks" ? "1" : "0.01"} value={line.quantity} onChange={(event) => updateWastageLine(index, "quantity", event.target.value)} placeholder={entryUnit === "pint" ? "e.g. 0.50" : measuredByVolume ? "e.g. 50" : product?.category === "Soft Drinks" ? "e.g. 1" : "e.g. 0.5"} />
                        {product?.recipeId && <p className="text-xs text-muted-foreground">{recipePreview ? recipeWastageDescription({ recipeWastage: recipePreview } as WastageRecord) : "Configure a valid recipe and enter a whole number of pours."} Prepared premix available here: {recipe?.premixStockMlBySite[wastageForm.siteId || siteId] ?? 0} ml. A 100ml deal wastes 100ml premix, not 50ml; mixers scale to all drinks in the deal.</p>}
                        {(measuredByVolume || entryUnit === "pint") && <p className="text-xs text-muted-foreground">{volumePreview || (product?.category === "Draught" ? "1 UK pint = 568.26 ml." : product?.category === "Soft Drinks" ? "Uses the saved container volume and case size; post-mix uses the configured ratio to convert finished-drink ml to syrup." : "50 ml is 2 shots (25 ml per shot).")}</p>}
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="justify-self-start sm:mb-0.5" disabled={wastageForm.lines.length === 1} onClick={() => setWastageForm((current) => ({ ...current, lines: current.lines.filter((_, lineIndex) => lineIndex !== index) }))}>Remove</Button>
                    </div>
                  );
                })}
              </div>
              <Button type="button" variant="outline" size="sm" className="w-full gap-1.5 sm:w-auto" disabled={!pickerProducts.length} onClick={() => setWastageForm((current) => ({ ...current, lines: [...current.lines, { productId: "", quantity: "", unit: "" }] }))}><Plus size={14} /> Add item</Button>
              {!entrySiteId ? <p className="text-xs text-muted-foreground">Choose a pub first to see its stock items.</p> : !pickerProducts.length && <p className="text-xs text-muted-foreground">No active catalogue items available. Recipes need prepared stock here.</p>}
            </section>
            <div className="space-y-1.5"><Label htmlFor="wastage-date">Date</Label><Input id="wastage-date" type="date" value={wastageForm.date} onChange={(event) => setWastageForm({ ...wastageForm, date: event.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="wastage-by">Recorded by</Label><Input id="wastage-by" value={memberName || wastageForm.recordedBy} readOnly onChange={(event) => setWastageForm({ ...wastageForm, recordedBy: event.target.value })} placeholder="Staff name" /></div>
            <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wastage-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="wastage-notes" value={wastageForm.notes} onChange={(event) => setWastageForm({ ...wastageForm, notes: event.target.value })} placeholder="Add a short note if useful" rows={3} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setWastageOpen(false)}>Cancel</Button><Button onClick={addWastage}>Save all wastage</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cleaningOpen} onOpenChange={setCleaningOpen}>
        <DialogContent className="gap-6 sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl">Log a line clean</DialogTitle>
            <DialogDescription>Select any draught products supplied to this pub, even if they are not connected in draught setup. Record only the products you cleaned.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <div className="space-y-3 sm:col-span-2">
              <Label htmlFor="cleaning-site">Pub</Label>
              <Select value={cleaningForm.siteId || (siteId !== "group" ? siteId : "choose-site")} onValueChange={(value) => value && setCleaningForm({ ...cleaningForm, siteId: value === "choose-site" ? "" : value, linePints: {} })}>
                <SelectTrigger id="cleaning-site" className="w-full"><SelectValue placeholder="Choose a pub" /></SelectTrigger>
                <SelectContent>{siteId === "group" && <SelectItem value="choose-site">Choose a pub</SelectItem>}{visibleSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {cleaningProducts.length ? (
              <div className="space-y-3 sm:col-span-2">
                <p className="text-sm font-medium">Choose products and pints drawn off</p>
                <p className="text-xs text-muted-foreground">Only ticked products are recorded. Configured lines use their saved pint amount; other products start at 3 pints.</p>
                <div className="max-h-80 space-y-4 overflow-y-auto p-1">
                  {cleaningProducts.map((product) => {
                    const selected = Object.hasOwn(cleaningForm.linePints, product.id);
                    return (
                      <div key={product.id} className="grid min-w-0 gap-4 rounded-md border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_9rem] sm:items-center">
                        <div className="flex min-w-0 items-start gap-3">
                          <Checkbox id={`clean-product-${product.id}`} checked={selected} onCheckedChange={(checked) => setCleaningForm((current) => {
                            const linePints = { ...current.linePints };
                            if (checked) linePints[product.id] = String(defaultCleaningPints(product.id));
                            else delete linePints[product.id];
                            return { ...current, linePints };
                          })} />
                          <div className="min-w-0"><Label htmlFor={`clean-product-${product.id}`} className="block break-words text-sm font-medium leading-6">{productLabel(product)}</Label><p className="mt-1 break-words text-xs leading-5 text-muted-foreground">{product.pack} · {data.suppliers.find((supplier) => supplier.id === product.supplierId)?.name}</p></div>
                        </div>
                        {selected && <div className="space-y-2"><Label htmlFor={`cleaning-pints-${product.id}`}>Pints drawn off</Label><Input id={`cleaning-pints-${product.id}`} aria-label={`Pints drawn off for ${productLabel(product)} · ${product.pack}`} type="number" min="0.1" step="0.1" className="w-full tabular-nums" value={cleaningForm.linePints[product.id]} onChange={(event) => setCleaningForm((current) => ({ ...current, linePints: { ...current.linePints, [product.id]: event.target.value } }))} /></div>}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="rounded-md border border-dashed border-border bg-muted/40 p-3 text-sm text-muted-foreground sm:col-span-2">{cleaningSiteId ? "No active draught products supplied to this pub. Check its supplier assignments and product catalogue." : "Choose a pub to see its draught products."}</p>
            )}
            <div className="space-y-2"><Label htmlFor="cleaning-date">Date</Label><Input id="cleaning-date" type="date" value={cleaningForm.date} onChange={(event) => setCleaningForm({ ...cleaningForm, date: event.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="cleaning-time">Time</Label><Input id="cleaning-time" type="time" value={cleaningForm.time} onChange={(event) => setCleaningForm({ ...cleaningForm, time: event.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="cleaning-method">Method / solution</Label><Input id="cleaning-method" value={cleaningForm.method} onChange={(event) => setCleaningForm({ ...cleaningForm, method: event.target.value })} placeholder="e.g. line-cleaning solution" /></div>
            <div className="space-y-2"><Label htmlFor="cleaning-by">Cleaned by</Label><Input id="cleaning-by" value={cleaningForm.cleanedBy} onChange={(event) => setCleaningForm({ ...cleaningForm, cleanedBy: event.target.value })} placeholder="Staff name" /></div>
            <div className="space-y-2"><Label htmlFor="cleaning-check">Checked by <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="cleaning-check" value={cleaningForm.checkedBy} onChange={(event) => setCleaningForm({ ...cleaningForm, checkedBy: event.target.value })} placeholder="Staff name" /></div>
            <div className="space-y-2"><Label htmlFor="cleaning-due">Next due <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="cleaning-due" type="date" value={cleaningForm.nextDueDate} onChange={(event) => setCleaningForm({ ...cleaningForm, nextDueDate: event.target.value })} /></div>
            <div className="space-y-3 sm:col-span-2"><Label htmlFor="cleaning-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="cleaning-notes" value={cleaningForm.notes} onChange={(event) => setCleaningForm({ ...cleaningForm, notes: event.target.value })} placeholder="Add anything the next shift should know" rows={3} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setCleaningOpen(false)}>Cancel</Button><Button onClick={addCleaning} disabled={!selectedCleaningProducts.length}>Save cleaning records</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {!cellarReady ? <div className="sr-only" aria-live="polite">Loading records</div> : null}
      <div className="flex items-center gap-2 text-[10px] text-muted-foreground"><CalendarDays size={13} /> {period === "day" ? "Day view" : period === "week" ? "Week view" : "Month view"} · {today ? displayDate(today) : ""} {timeNow && view === "cleaning" && <><Clock3 size={13} /> local time</>}</div>
    </div>
  );
}
