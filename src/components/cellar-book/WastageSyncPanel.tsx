"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Button } from "@/components/ui/button";

export default function WastageSyncPanel() {
  const { refreshWorkspace, saveStatus, retrySave } = useCellarBook();
  const [error, setError] = useState("");
  const [lastChecked, setLastChecked] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const refresh = useCallback(async () => {
    if (running.current || saveStatus !== "saved") return;
    running.current = true; setBusy(true);
    try {
      await refreshWorkspace();
      setError(""); setLastChecked(new Date().toLocaleTimeString("en-GB"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t fetch the latest wastage. Try Refresh wastage again.");
    } finally { running.current = false; setBusy(false); }
  }, [refreshWorkspace, saveStatus]);

  useEffect(() => {
    // Fetch on entry/after saved edits, then while visible and when returning to the tab.
    const check = () => { if (document.visibilityState !== "hidden") void refresh(); };
    const initial = window.setTimeout(check, 0);
    const interval = window.setInterval(check, 15000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(initial); window.clearInterval(interval);
      window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check);
    };
  }, [refresh]);

  return <section className="space-y-2 rounded-md border border-border bg-card p-4" aria-label="Shared wastage sync">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold">Shared staff wastage</h3><p className="mt-1 text-xs text-muted-foreground">Shows all staff entries at your assigned pubs, not just your own. Checks for saved entries every 15 seconds. The selected pub and Daily / Weekly / Monthly filters still apply.</p></div>
      <Button variant="outline" size="sm" disabled={busy || saveStatus !== "saved"} onClick={() => void refresh()}>{busy ? "Checking wastage…" : "Refresh wastage"}</Button>
    </div>
    <p role="status" className="text-xs text-muted-foreground">{saveStatus === "error" ? "Your changes have not saved. Other staff cannot see them yet." : saveStatus === "saving" ? "Saving your changes. Shared refresh waits so your edits are kept." : busy ? "Checking for other staff’s entries…" : lastChecked ? `Last checked at ${lastChecked}.` : "Waiting to check shared entries."}</p>
    {saveStatus === "error" && <Button variant="outline" size="sm" onClick={retrySave}>Retry saving changes</Button>}
    {error && <p role="alert" className="text-xs text-destructive">Couldn’t refresh shared wastage: {error} Existing records and local edits have been kept.</p>}
  </section>;
}
