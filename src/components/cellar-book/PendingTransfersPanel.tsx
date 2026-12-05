"use client";

import { useEffect, useState } from "react";
import { listPendingCellarTransfers, receiveCellarTransfer } from "@/app/cellar-transfer-actions";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Button } from "@/components/ui/button";
import { transferDisplay } from "@/lib/cellar-transfer-units";
import { formatQuantity } from "@/lib/cellar-utils";

type Pending = Awaited<ReturnType<typeof listPendingCellarTransfers>>[number];
export default function PendingTransfersPanel() {
  const { groupId, saveStatus, siteId, allowedSiteIds, refreshWorkspace } = useCellarBook();
  const [rows, setRows] = useState<Pending[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = () => { void listPendingCellarTransfers(groupId).then((result) => { if (active) { setRows(result); setError(""); setLoading(false); } }).catch(() => { if (active) { setError("Couldn’t load incoming transfers. Refresh to try again."); setLoading(false); } }); };
    load();
    const timer = window.setInterval(load, 15000);
    window.addEventListener("focus", load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [groupId, refresh]);
  const decide = async (transfer: Pending, decision: "Accepted" | "Rejected") => {
    if (busy || saveStatus !== "saved") return;
    if (!window.confirm(decision === "Accepted" ? `Confirm all ${formatQuantity(transferDisplay(transfer).quantity)} ${transferDisplay(transfer).unit} of ${transfer.productName} have arrived at ${transfer.toSiteName}? ${transfer.recordOnly ? "Record only — stock levels stay unchanged." : "This adds that quantity to the pub’s stock."}` : transfer.recordOnly ? "Reject this transfer record? Stock levels stay unchanged." : "Reject this delivery and return its quantity to the sending pub’s stock?")) return;
    setBusy(true); setError("");
    try { await receiveCellarTransfer(groupId, transfer.id, decision); await refreshWorkspace(); setRefresh((value) => value + 1); setBusy(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The transfer could not be confirmed. Refresh before retrying."); setBusy(false); }
  };
  const visible = rows.filter((row) => siteId === "group" ? allowedSiteIds.includes(row.fromSiteId) || allowedSiteIds.includes(row.toSiteId) : row.fromSiteId === siteId || row.toSiteId === siteId);
  return <section className="space-y-3 rounded-md border border-border bg-card p-4 sm:p-5" aria-label="Pending stock transfers">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-heading text-xl">Transfers awaiting receipt</h3><Button variant="outline" size="sm" disabled={busy} onClick={() => setRefresh((value) => value + 1)}>Refresh transfers</Button></div>
    <p className="text-xs text-muted-foreground">New transfers are records only: accepting or rejecting them never adjusts stock. Older pending transfers retain their original stock adjustments. Only receiving-pub staff with Transfer stock access can decide.</p>
    {saveStatus !== "saved" && <p className="text-xs text-warning">Save or retry your current edits before receiving transfers.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {loading && <p className="text-sm text-muted-foreground">Loading transfers…</p>}
    {!loading && !visible.length && !error && <p className="text-sm text-muted-foreground">No transfers awaiting receipt for this pub.</p>}
    {visible.map((row) => <article key={row.id} className="space-y-2 rounded-md border border-border p-3 text-xs">
      <p className="break-words font-semibold">{row.productName} · {formatQuantity(transferDisplay(row).quantity)} {transferDisplay(row).unit}</p>
      <p className="break-words">From: {row.fromSiteName} · {row.fromLocation || "Pub stock"}</p><p className="break-words">To: {row.toSiteName} · {row.toLocation || "Pub stock"}</p>
      <p>{row.date} · sent by {row.transferredBy} · Awaiting acceptance{row.recordOnly ? " · Record only (no stock adjustment)" : ""}</p>{row.notes && <p className="break-words">{row.notes}</p>}
      {row.canReceive && <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || saveStatus !== "saved"} onClick={() => void decide(row, "Accepted")}>Accept delivery</Button><Button variant="outline" size="sm" disabled={busy || saveStatus !== "saved"} onClick={() => void decide(row, "Rejected")}>Reject delivery</Button></div>}
    </article>)}
  </section>;
}
