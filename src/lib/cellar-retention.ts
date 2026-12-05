import type { StockCount } from "@/lib/cellar-data";
import type { CellarPayload } from "@/lib/cellar-workspace";

/** UTC calendar subtraction clamped at month end (March 31 minus 2 = January 31). */
export function calendarMonthsAgo(now: Date, months: number): string {
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(now.getUTCDate(), last));
  return target.toISOString().slice(0, 10);
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
export function completedCountDate(count: StockCount): string | undefined {
  const auditDate = count.audit?.find((event) => event.action === "Completed")?.at?.slice(0, 10);
  const date = count.completedAt?.slice(0, 10) ?? auditDate ?? count.date;
  return validDate(date) ? date : undefined;
}
export function applyCellarRetention(payload: CellarPayload, now = new Date()): { payload: CellarPayload; changed: boolean } {
  const countCutoff = calendarMonthsAgo(now, 12), wastageCutoff = calendarMonthsAgo(now, 2);
  const counts = payload.data.counts.filter((count) => count.status !== "Complete" || !completedCountDate(count) || completedCountDate(count)! >= countCutoff);
  const wastage = payload.operations.wastage.filter((entry) => !validDate(entry.date) || entry.date >= wastageCutoff);
  const changed = counts.length !== payload.data.counts.length || wastage.length !== payload.operations.wastage.length;
  return { changed, payload: changed ? { ...payload, data: { ...payload.data, counts }, operations: { ...payload.operations, wastage } } : payload };
}
