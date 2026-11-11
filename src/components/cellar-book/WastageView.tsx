"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CalendarDays, CheckCircle2, Clock3, Droplets, PackagePlus, Plus, Wine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { money, siteName } from "@/lib/cellar-utils";
import { toast } from "sonner";

type Period = "day" | "week" | "month";
type View = "wastage" | "cleaning";
type WastageReason = "Spillage" | "Expired" | "Over-pour" | "Breakage" | "Quality" | "Other";

interface WastageRecord {
  id: string;
  date: string;
  siteId: string;
  productId: string;
  itemName: string;
  quantity: number;
  unit: string;
  reason: WastageReason;
  recordedBy: string;
  notes: string;
}

interface CleaningRecord {
  id: string;
  date: string;
  time: string;
  siteId: string;
  productId: string;
  lineName: string;
  method: string;
  cleanedBy: string;
  checkedBy: string;
  nextDueDate: string;
  notes: string;
}

interface OperationsStore {
  wastage: WastageRecord[];
  cleaning: CleaningRecord[];
}

const STORAGE_KEY = "cellarbook-operations-v1";
const periods: { id: Period; label: string }[] = [
  { id: "day", label: "Daily" },
  { id: "week", label: "Weekly" },
  { id: "month", label: "Monthly" },
];
const reasons: WastageReason[] = ["Spillage", "Expired", "Over-pour", "Breakage", "Quality", "Other"];
const EMPTY_STORE: OperationsStore = { wastage: [], cleaning: [] };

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
  return { date: today, siteId, productId: "", quantity: "", reason: "Spillage" as WastageReason, recordedBy: "", notes: "" };
}

function emptyCleaningForm(siteId: string, today: string, time: string) {
  return { date: today, time, siteId, productId: "", method: "", cleanedBy: "", checkedBy: "", nextDueDate: "", notes: "" };
}

export default function WastageView() {
  const { data, siteId, role, canDo, ready: cellarReady } = useCellarBook();
  const [view, setView] = useState<View>("wastage");
  const [period, setPeriod] = useState<Period>("day");
  const [today, setToday] = useState("");
  const [timeNow, setTimeNow] = useState("");
  const [store, setStore] = useState<OperationsStore>(EMPTY_STORE);
  const [storeReady, setStoreReady] = useState(false);
  const [wastageOpen, setWastageOpen] = useState(false);
  const [cleaningOpen, setCleaningOpen] = useState(false);
  const [wastageForm, setWastageForm] = useState(emptyWastageForm("", ""));
  const [cleaningForm, setCleaningForm] = useState(emptyCleaningForm("", "", ""));

  useEffect(() => {
    const now = new Date();
    setToday(dateKey(now));
    setTimeNow(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<OperationsStore>;
        setStore({
          wastage: Array.isArray(parsed.wastage) ? parsed.wastage : [],
          cleaning: Array.isArray(parsed.cleaning) ? parsed.cleaning : [],
        });
      }
    } catch {
      setStore(EMPTY_STORE);
    }
    setStoreReady(true);
  }, []);

  useEffect(() => {
    if (storeReady) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }, [store, storeReady]);

  useEffect(() => {
    if (!today) return;
    setWastageForm((current) => ({ ...current, date: current.date || today, siteId: current.siteId || (siteId === "group" ? "" : siteId) }));
    setCleaningForm((current) => ({ ...current, date: current.date || today, time: current.time || timeNow, siteId: current.siteId || (siteId === "group" ? "" : siteId) }));
  }, [siteId, timeNow, today]);

  const allowedSiteIds = role === "Site Manager" ? ["york"] : role === "Bar Supervisor" ? ["leeds"] : role === "Area Manager" || role === "Stock Taker" ? ["leeds", "york"] : data.sites.map((site) => site.id);
  const visibleSites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const visibleSiteIds = siteId === "group" ? allowedSiteIds : [siteId];
  const selectedSite = visibleSites.find((site) => site.id === siteId);
  const periodFrom = today ? periodStart(period, today) : "";
  const visibleWastage = useMemo(() => store.wastage.filter((record) => visibleSiteIds.includes(record.siteId) && record.date >= periodFrom && record.date <= today).sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`)), [store.wastage, visibleSiteIds, periodFrom, today]);
  const visibleCleaning = useMemo(() => store.cleaning.filter((record) => visibleSiteIds.includes(record.siteId) && record.date >= periodFrom && record.date <= today).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)), [store.cleaning, visibleSiteIds, periodFrom, today]);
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
      const estimatedValue = entries.reduce((sum, record) => sum + (data.products.find((product) => product.id === record.productId)?.cost ?? 0) * record.quantity, 0);
      return { weekStart, entries: entries.length, estimatedValue };
    });
  }, [data.products, store.wastage, today, visibleSiteIds]);
  const estimatedLoss = visibleWastage.reduce((total, record) => total + (data.products.find((product) => product.id === record.productId)?.cost ?? 0) * record.quantity, 0);
  const canRecord = role !== "Stock Taker";
  const canAddProducts = canDo("edit");
  const draughtProducts = data.products.filter((product) => product.category === "Draught");

  const addWastage = () => {
    const product = data.products.find((item) => item.id === wastageForm.productId);
    const chosenSiteId = wastageForm.siteId || (siteId !== "group" ? siteId : "");
    const quantity = Number(wastageForm.quantity);
    if (!product || !chosenSiteId || !wastageForm.date || !Number.isFinite(quantity) || quantity <= 0 || !wastageForm.recordedBy.trim()) {
      toast.error("Add a pub, item, quantity, date and name before saving.");
      return;
    }
    const record: WastageRecord = {
      id: crypto.randomUUID(),
      date: wastageForm.date,
      siteId: chosenSiteId,
      productId: product.id,
      itemName: product.name,
      quantity,
      unit: product.unit,
      reason: wastageForm.reason,
      recordedBy: wastageForm.recordedBy.trim(),
      notes: wastageForm.notes.trim(),
    };
    setStore((current) => ({ ...current, wastage: [record, ...current.wastage] }));
    setWastageOpen(false);
    setWastageForm(emptyWastageForm(siteId === "group" ? "" : siteId, today));
    toast.success("Wastage entry saved in this browser.");
  };

  const addCleaning = () => {
    const product = data.products.find((item) => item.id === cleaningForm.productId);
    const chosenSiteId = cleaningForm.siteId || (siteId !== "group" ? siteId : "");
    if (!product || product.category !== "Draught" || !chosenSiteId || !cleaningForm.date || !cleaningForm.time || !cleaningForm.method.trim() || !cleaningForm.cleanedBy.trim()) {
      toast.error("Add a pub, draught line, date, time, cleaning method and name before saving.");
      return;
    }
    const record: CleaningRecord = {
      id: crypto.randomUUID(),
      date: cleaningForm.date,
      time: cleaningForm.time,
      siteId: chosenSiteId,
      productId: product.id,
      lineName: product.name,
      method: cleaningForm.method.trim(),
      cleanedBy: cleaningForm.cleanedBy.trim(),
      checkedBy: cleaningForm.checkedBy.trim(),
      nextDueDate: cleaningForm.nextDueDate,
      notes: cleaningForm.notes.trim(),
    };
    setStore((current) => ({ ...current, cleaning: [record, ...current.cleaning] }));
    setCleaningOpen(false);
    setCleaningForm(emptyCleaningForm(siteId === "group" ? "" : siteId, today, timeNow));
    toast.success("Line-cleaning record saved in this browser.");
  };

  const periodLabel = period === "day" ? "today" : period === "week" ? "this week" : "this month";
  const dueLabel = (date: string) => {
    if (!date) return "No due date";
    if (date < today) return "Overdue";
    if (date === today) return "Due today";
    return `Due ${displayDate(date)}`;
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Daily cellar records</p>
          <h2 className="mt-1 font-heading text-3xl tracking-tight">Keep the small losses visible.</h2>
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
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Entries {periodLabel}</p><p className="mt-1 font-heading text-3xl tabular-nums">{visibleWastage.length}</p><p className="mt-1 text-xs text-muted-foreground">Each entry stays attached to its pub and stock item.</p></article>
            {canDo("view-prices") && <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Estimated stock value</p><p className="mt-1 font-heading text-3xl tabular-nums">{money(estimatedLoss)}</p><p className="mt-1 text-xs text-muted-foreground">Based on the catalogue cost per count unit.</p></article>}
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
              <div className="grid grid-cols-4 gap-2 border-t border-border pt-3 sm:grid-cols-8">{wastageTrend.map((week) => <div key={week.weekStart} className="min-w-0 text-center"><p className="text-[10px] tabular-nums text-muted-foreground">{new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit" }).format(new Date(`${week.weekStart}T00:00:00`))}</p><p className="mt-1 truncate text-xs font-semibold tabular-nums">{week.entries} {week.entries === 1 ? "entry" : "entries"}</p>{canDo("view-prices") && <p className="mt-0.5 truncate text-[10px] tabular-nums text-muted-foreground">{money(week.estimatedValue)}</p>}</div>)}</div>
            </div> : <div className="px-4 py-8 text-center sm:px-5"><p className="text-sm font-semibold">No wastage logged in these eight weeks</p><p className="mt-1 text-xs text-muted-foreground">Record losses as they happen and the weekly trend will build here.</p></div>}
          </section>
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Wastage register</p><h3 className="mt-1 font-heading text-2xl">{visibleWastage.length} {visibleWastage.length === 1 ? "entry" : "entries"}</h3></div>{canRecord && <Button variant="outline" size="sm" className="gap-2" onClick={() => setWastageOpen(true)}><Plus size={14} /> Add entry</Button>}</div>
            {visibleWastage.length ? <div className="divide-y divide-border">{visibleWastage.map((record) => <article key={record.id} className="grid gap-2 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-center sm:px-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold">{record.itemName}</p><span className="rounded-sm bg-accent px-2 py-0.5 text-[10px] font-medium text-accent-foreground">{record.reason}</span></div><p className="mt-1 text-xs text-muted-foreground">{siteName(record.siteId, data.sites)} · {displayDate(record.date)} · {record.recordedBy}</p>{record.notes && <p className="mt-2 text-sm text-muted-foreground">{record.notes}</p>}</div><p className="text-sm font-semibold tabular-nums sm:text-right">{record.quantity} {record.unit}</p></article>)}</div> : <div className="grid min-h-52 place-items-center px-5 py-8 text-center"><div className="max-w-sm"><span className="mx-auto grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><AlertTriangle size={18} /></span><p className="mt-3 font-heading text-2xl">No wastage recorded {periodLabel}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">When something is spilled, expired or written off, add it here to keep the pub’s stock picture honest.</p>{canRecord && <Button className="mt-4 gap-2" onClick={() => setWastageOpen(true)}><Plus size={15} /> Record wastage</Button>}</div></div>}
          </section>
        </>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-2">
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Lines cleaned {periodLabel}</p><p className="mt-1 font-heading text-3xl tabular-nums">{visibleCleaning.length}</p><p className="mt-1 text-xs text-muted-foreground">A timestamped record for each draught line.</p></article>
            <article className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Next clean due</p><p className="mt-1 flex items-center gap-2 font-heading text-2xl">{visibleCleaning.find((record) => record.nextDueDate)?.nextDueDate ? displayDate(visibleCleaning.filter((record) => record.nextDueDate).sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))[0]?.nextDueDate ?? "") : "Not scheduled"}</p><p className="mt-1 text-xs text-muted-foreground">Set a due date when you save a cleaning record.</p></article>
          </section>
          <section className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Line-cleaning register</p><h3 className="mt-1 font-heading text-2xl">{visibleCleaning.length} {visibleCleaning.length === 1 ? "record" : "records"}</h3></div>{canRecord && <Button variant="outline" size="sm" className="gap-2" onClick={() => setCleaningOpen(true)}><Plus size={14} /> Log a clean</Button>}</div>
            {visibleCleaning.length ? <div className="divide-y divide-border">{visibleCleaning.map((record) => {
              const status = dueLabel(record.nextDueDate);
              const overdue = status === "Overdue" || status === "Due today";
              return <article key={record.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold">{record.lineName}</p><span className={`rounded-sm px-2 py-0.5 text-[10px] font-medium ${overdue ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground"}`}>{status}</span></div><p className="mt-1 text-xs text-muted-foreground">{siteName(record.siteId, data.sites)} · {displayDate(record.date)} at {record.time} · cleaned by {record.cleanedBy}</p><p className="mt-2 text-sm">{record.method}{record.checkedBy ? ` · checked by ${record.checkedBy}` : ""}</p>{record.notes && <p className="mt-1 text-sm text-muted-foreground">{record.notes}</p>}</div><div className="flex items-center gap-2 text-xs text-muted-foreground sm:justify-end"><span className="grid size-8 place-items-center rounded-full bg-secondary text-primary"><CheckCircle2 size={16} /></span><span className="max-w-40 truncate">{status === "Overdue" ? <span className="text-destructive">Overdue · {displayDate(record.nextDueDate)}</span> : status}</span></div></article>;
            })}</div> : <div className="grid min-h-52 place-items-center px-5 py-8 text-center"><div className="max-w-sm"><span className="mx-auto grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><Droplets size={18} /></span><p className="mt-3 font-heading text-2xl">No line cleans recorded {periodLabel}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Log the line, method, person and next due date after each cellar clean.</p>{canRecord && <Button className="mt-4 gap-2" onClick={() => setCleaningOpen(true)}><Plus size={15} /> Log a line clean</Button>}</div></div>}
          </section>
        </>
      )}

      {canAddProducts && <p className="text-xs leading-5 text-muted-foreground">Need to record a cocktail mix or another house item? <Link href="/products" className="font-semibold text-primary underline underline-offset-4">Add it to the stock catalogue</Link>, then select it in a wastage entry.</p>}

      <Dialog open={wastageOpen} onOpenChange={setWastageOpen}>
        <DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">Record wastage</DialogTitle><DialogDescription>Keep the quantity, reason and pub together. This entry is saved in this browser.</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wastage-site">Pub</Label><Select value={wastageForm.siteId || (siteId !== "group" ? siteId : "choose-site")} onValueChange={(value) => value && setWastageForm({ ...wastageForm, siteId: value === "choose-site" ? "" : value })}><SelectTrigger id="wastage-site" className="w-full"><SelectValue placeholder="Choose a pub" /></SelectTrigger><SelectContent>{siteId === "group" && <SelectItem value="choose-site">Choose a pub</SelectItem>}{visibleSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wastage-product">Stock item</Label><Select value={wastageForm.productId || "choose-item"} onValueChange={(value) => value && setWastageForm({ ...wastageForm, productId: value === "choose-item" ? "" : value })}><SelectTrigger id="wastage-product" className="w-full"><SelectValue placeholder="Choose an item" /></SelectTrigger><SelectContent><SelectItem value="choose-item">Choose an item</SelectItem>{data.products.map((product) => <SelectItem key={product.id} value={product.id}>{product.name} · per {product.unit}</SelectItem>)}</SelectContent></Select>{data.products.length === 0 && <p className="text-xs text-muted-foreground">Add stock items in the catalogue first.</p>}</div><div className="space-y-1.5"><Label htmlFor="wastage-quantity">Quantity</Label><Input id="wastage-quantity" type="number" min="0.01" step="0.01" value={wastageForm.quantity} onChange={(event) => setWastageForm({ ...wastageForm, quantity: event.target.value })} placeholder="e.g. 0.5" /></div><div className="space-y-1.5"><Label htmlFor="wastage-reason">Reason</Label><Select value={wastageForm.reason} onValueChange={(value) => value && setWastageForm({ ...wastageForm, reason: value as WastageReason })}><SelectTrigger id="wastage-reason" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{reasons.map((reason) => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5"><Label htmlFor="wastage-date">Date</Label><Input id="wastage-date" type="date" value={wastageForm.date} onChange={(event) => setWastageForm({ ...wastageForm, date: event.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="wastage-by">Recorded by</Label><Input id="wastage-by" value={wastageForm.recordedBy} onChange={(event) => setWastageForm({ ...wastageForm, recordedBy: event.target.value })} placeholder="Staff name" /></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="wastage-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="wastage-notes" value={wastageForm.notes} onChange={(event) => setWastageForm({ ...wastageForm, notes: event.target.value })} placeholder="Add a short note if useful" rows={3} /></div></div><DialogFooter><Button variant="outline" onClick={() => setWastageOpen(false)}>Cancel</Button><Button onClick={addWastage}>Save wastage</Button></DialogFooter></DialogContent>
      </Dialog>

      <Dialog open={cleaningOpen} onOpenChange={setCleaningOpen}>
        <DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">Log a line clean</DialogTitle><DialogDescription>Record the draught line, cleaning method, person responsible and next due date.</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="cleaning-site">Pub</Label><Select value={cleaningForm.siteId || (siteId !== "group" ? siteId : "choose-site")} onValueChange={(value) => value && setCleaningForm({ ...cleaningForm, siteId: value === "choose-site" ? "" : value })}><SelectTrigger id="cleaning-site" className="w-full"><SelectValue placeholder="Choose a pub" /></SelectTrigger><SelectContent>{siteId === "group" && <SelectItem value="choose-site">Choose a pub</SelectItem>}{visibleSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name} · {site.town}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="cleaning-line">Draught line</Label><Select value={cleaningForm.productId || "choose-line"} onValueChange={(value) => value && setCleaningForm({ ...cleaningForm, productId: value === "choose-line" ? "" : value })}><SelectTrigger id="cleaning-line" className="w-full"><SelectValue placeholder="Choose a line" /></SelectTrigger><SelectContent><SelectItem value="choose-line">Choose a line</SelectItem>{draughtProducts.map((product) => <SelectItem key={product.id} value={product.id}>{product.name}</SelectItem>)}</SelectContent></Select>{draughtProducts.length === 0 && <p className="text-xs text-muted-foreground">Add draught products in the catalogue to list the lines here.</p>}</div><div className="space-y-1.5"><Label htmlFor="cleaning-date">Date</Label><Input id="cleaning-date" type="date" value={cleaningForm.date} onChange={(event) => setCleaningForm({ ...cleaningForm, date: event.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="cleaning-time">Time</Label><Input id="cleaning-time" type="time" value={cleaningForm.time} onChange={(event) => setCleaningForm({ ...cleaningForm, time: event.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="cleaning-method">Method / solution</Label><Input id="cleaning-method" value={cleaningForm.method} onChange={(event) => setCleaningForm({ ...cleaningForm, method: event.target.value })} placeholder="e.g. line-cleaning solution" /></div><div className="space-y-1.5"><Label htmlFor="cleaning-by">Cleaned by</Label><Input id="cleaning-by" value={cleaningForm.cleanedBy} onChange={(event) => setCleaningForm({ ...cleaningForm, cleanedBy: event.target.value })} placeholder="Staff name" /></div><div className="space-y-1.5"><Label htmlFor="cleaning-check">Checked by <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="cleaning-check" value={cleaningForm.checkedBy} onChange={(event) => setCleaningForm({ ...cleaningForm, checkedBy: event.target.value })} placeholder="Staff name" /></div><div className="space-y-1.5"><Label htmlFor="cleaning-due">Next due <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="cleaning-due" type="date" value={cleaningForm.nextDueDate} onChange={(event) => setCleaningForm({ ...cleaningForm, nextDueDate: event.target.value })} /></div><div className="space-y-1.5 sm:col-span-2"><Label htmlFor="cleaning-notes">Notes <span className="font-normal text-muted-foreground">(optional)</span></Label><Textarea id="cleaning-notes" value={cleaningForm.notes} onChange={(event) => setCleaningForm({ ...cleaningForm, notes: event.target.value })} placeholder="Add anything the next shift should know" rows={3} /></div></div><DialogFooter><Button variant="outline" onClick={() => setCleaningOpen(false)}>Cancel</Button><Button onClick={addCleaning}>Save cleaning record</Button></DialogFooter></DialogContent>
      </Dialog>

      {!cellarReady || !storeReady ? <div className="sr-only" aria-live="polite">Loading records</div> : null}
      <div className="flex items-center gap-2 text-[10px] text-muted-foreground"><CalendarDays size={13} /> {period === "day" ? "Day view" : period === "week" ? "Week view" : "Month view"} · {today ? displayDate(today) : ""} {timeNow && view === "cleaning" && <><Clock3 size={13} /> local time</>}</div>
    </div>
  );
}
