"use client";

import { useState } from "react";
import { previewCatalogueClassifications, applyCatalogueClassifications } from "@/app/cellar-classification-actions";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";

type Preview = Awaited<ReturnType<typeof previewCatalogueClassifications>>;
export default function ClassificationImport() {
  const { role, groupId, groupName, saveStatus, flushSave, refreshWorkspace } = useCellarBook();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  if (role !== "Group Admin") return null;
  const loadFile = async (file?: File) => {
    setPreview(null); setCsv(""); setConfirmed(false); setError(""); setSuccess("");
    if (!file) return;
    if (file.size > 300_000) { setError("Choose the reviewed CSV under 300 KB."); return; }
    setBusy(true);
    try { setCsv(await file.text()); }
    catch { setError("Couldn’t read the CSV. Select it again."); }
    finally { setBusy(false); }
  };
  const inspect = async () => {
    setBusy(true); setError(""); setSuccess(""); setConfirmed(false); setPreview(null);
    try {
      if (!await flushSave()) throw Error("Save or retry current edits before importing classifications.");
      setPreview(await previewCatalogueClassifications(groupId, csv));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Preview failed. Nothing changed."); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!preview || !confirmed || preview.issues.length || busy) return;
    setBusy(true); setError("");
    try {
      if (!await flushSave()) throw Error("Save current edits first, then preview again.");
      const result = await applyCatalogueClassifications(groupId, csv, { revision: preview.revision, digest: preview.digest });
      setPreview(null); setConfirmed(false); setSuccess(`Applied ${result.changes.length} classification changes to ${groupName}. Stock and prices were not imported.`);
      try { await refreshWorkspace(); }
      catch { setError("Changes were applied, but this page could not refresh. Copy any unsaved edits, then reload. Do not apply again without a new preview."); }
    } catch (cause) { setPreview(null); setConfirmed(false); setError(cause instanceof Error ? cause.message : "Couldn’t confirm application. Preview again to check current classifications before retrying."); }
    finally { setBusy(false); }
  };
  return <details className="rounded-md border border-border bg-card p-4 sm:p-5">
    <summary className="cursor-pointer text-sm font-semibold">Apply reviewed classifications · Group Admin</summary>
    <div className="mt-4 space-y-3">
      <p className="text-xs text-muted-foreground">Organisation: <strong>{groupName}</strong>. Choose the reviewed classified CSV, preview exact matches, then confirm. Only spirit types and the confirmed Grenadine/Peach Syrup → Soft Drinks changes are applied. Stock, opening quantities, prices, units, supplier links and historical entries are never imported. Unmatched or duplicate rows block the entire import.</p>
      <Input aria-label="Reviewed classifications CSV" type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void loadFile(event.target.files?.[0])} />
      <Button variant="outline" disabled={busy || !csv || saveStatus !== "saved"} onClick={() => void inspect()}>Preview classification matches</Button>
      {saveStatus !== "saved" && <p className="text-xs text-warning">Wait for Saved or retry current edits before importing.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {success && <p role="status" className="text-sm text-success">{success}</p>}
      {preview && <div className="space-y-3">
        <p className="text-sm font-semibold">{preview.changes.length} changes · {preview.unchanged} already correct · {preview.skipped} unrelated rows ignored · {preview.issues.length} issues</p>
        {preview.issues.length > 0 && <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-xs text-destructive">{preview.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>}
        <div className="max-h-80 space-y-2 overflow-y-auto rounded-md border border-border p-3">{preview.changes.map(change => <article key={change.id} className="break-words border-b border-border pb-2 text-xs"><strong>{change.name}</strong> · {change.supplier}<p>{change.beforeCategory} / {change.beforeType} → {change.category} / {change.spiritType ?? "Syrup (no spirit type)"}</p></article>)}</div>
        <label className="flex items-start gap-3 text-sm"><Checkbox checked={confirmed} disabled={busy || !!preview.issues.length || !preview.changes.length} onCheckedChange={(checked) => setConfirmed(checked === true)} aria-label="Confirm classification changes for this organisation" /><span>I reviewed these matches and want to apply only these classifications to {groupName}.</span></label>
        <Button disabled={busy || !confirmed || !!preview.issues.length || !preview.changes.length || saveStatus !== "saved"} onClick={() => void apply()}>Apply reviewed classifications</Button>
      </div>}
    </div>
  </details>;
}
