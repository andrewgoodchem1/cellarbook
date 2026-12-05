"use client";

import { useEffect, useState } from "react";
import { getStockCountHistory } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";
import type { StockCountAudit } from "@/lib/cellar-data";
import { downloadCsv, formatQuantity } from "@/lib/cellar-utils";

export default function StockCountHistory({ groupId, countId, saveStatus }: { groupId: string; countId: string; saveStatus: string }) {
  const [events, setEvents] = useState<StockCountAudit[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getStockCountHistory(groupId, countId).then((rows) => { if (active) { setEvents(rows); setError(""); setLoading(false); } }).catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : "Could not load saved history."); setLoading(false); } });
    return () => { active = false; };
  }, [groupId, countId, saveStatus, retry]);
  const exportHistory = () => downloadCsv(`stocktake-history-${countId.replace(/[^a-zA-Z0-9_-]/g, "-")}.csv`, [
    ["Saved at (UTC)", "Staff", "Action", "Product", "Location", "Previous", "New", "Stock unit", "Was checked", "Now checked", "Removed IDs", "Restored IDs", "Other changes"],
    ...events.flatMap((event) => (event.changes.length ? event.changes : [null]).map((change) => [event.at, event.actorName, event.action, change?.product ?? "", change?.area ?? "", change?.before ?? "Not recorded", change?.after ?? "", change?.unit ?? "", change ? String(change.checkedBefore) : "", change ? String(change.checkedAfter) : "", event.removed.join("; "), event.restored.join("; "), (event.notes ?? []).join("; ")])),
  ]);
  return <details className="rounded-md border border-border bg-card p-4"><summary className="cursor-pointer text-sm font-semibold">Saved count-change history · {events.length} saves</summary><p className="mt-2 text-xs text-muted-foreground">Server-recorded staff and UTC time for saved changes from this release onwards, not every keystroke. Older activity cannot be reconstructed. Unsaved edits appear only after a successful save. Deleting a stocktake also deletes its history.</p>
    {loading && <p className="mt-2 text-xs">Loading saved history…</p>}{error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    <div className="my-3 flex gap-2"><Button size="sm" variant="outline" onClick={() => { setLoading(true); setRetry(retry + 1); }}>Refresh history</Button><Button size="sm" variant="outline" disabled={!events.length || Boolean(error)} onClick={exportHistory}>Export history CSV</Button></div>
    {!loading && !error && !events.length && <p className="text-xs">No saved change history is available for this sheet yet.</p>}
    <div className="max-h-96 space-y-3 overflow-y-auto">{[...events].reverse().map((event) => <article key={event.id} className="rounded border border-border p-3 text-xs"><p className="font-semibold">{event.actorName} · {event.action}</p><time dateTime={event.at} className="text-muted-foreground">{event.at.replace("T", " ").replace("Z", " UTC")}</time>{event.areasChanged && <p>Counting locations changed.</p>}{event.removed.length > 0 && <p>Removed from sheet: {event.removed.join(", ")}</p>}{event.restored.length > 0 && <p>Restored to sheet: {event.restored.join(", ")}</p>}{(event.notes ?? []).map((note, index) => <p key={`note-${index}`}>{note}</p>)}<ul className="mt-2 space-y-1">{event.changes.map((change, index) => <li key={index}>{change.product} · {change.area}: {change.before === null ? "Not recorded" : formatQuantity(change.before)} → {formatQuantity(change.after)} {change.unit} · {change.checkedBefore ? "checked" : "not checked"} → {change.checkedAfter ? "checked" : "not checked"}</li>)}</ul></article>)}</div>
  </details>;
}
