"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Button } from "@/components/ui/button";

export default function LedgerRefresh() {
  const { refreshWorkspace, saveStatus } = useCellarBook();
  const running = useRef(false);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    if (running.current || saveStatus !== "saved") return;
    running.current = true; setBusy(true);
    try { await refreshWorkspace(); setError(""); setChecked(new Date().toLocaleTimeString("en-GB")); }
    catch { setError("Couldn’t refresh the ledger. Existing records and edits are kept; try Refresh ledger again."); }
    finally { running.current = false; setBusy(false); }
  }, [refreshWorkspace, saveStatus]);
  useEffect(() => {
    const check = () => { if (document.visibilityState !== "hidden") void refresh(); };
    const initial = window.setTimeout(check, 0), interval = window.setInterval(check, 15000);
    window.addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    return () => { window.clearTimeout(initial); window.clearInterval(interval); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);
  return <section className="space-y-2 rounded-md border border-border bg-card p-4" aria-label="Shared ledger sync"><div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-xs text-muted-foreground">{saveStatus !== "saved" ? "Save or retry your edits before refreshing the ledger." : busy ? "Checking shared stock and transfers…" : checked ? `Ledger last checked at ${checked}. Checks every 15 seconds while visible.` : "Checking shared stock and transfers."}</p><Button variant="outline" size="sm" disabled={busy || saveStatus !== "saved"} onClick={() => void refresh()}>Refresh ledger</Button></div>{error && <p role="alert" className="text-xs text-destructive">{error}</p>}</section>;
}
