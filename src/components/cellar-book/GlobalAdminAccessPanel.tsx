"use client";

import { useState } from "react";
import { setGlobalAdminAccess } from "@/app/cellar-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

type Admin = { id: string; name: string; email: string; enabled: boolean };

export default function GlobalAdminAccessPanel({ initialAdmins }: { initialAdmins: Admin[] }) {
  const [admins, setAdmins] = useState(initialAdmins);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const changeAccess = async (admin: Admin, enabled: boolean) => {
    const description = enabled
      ? `Give ${admin.name} (${admin.email}) full Group Admin access to ALL existing and future organisations, including their staff, stock, prices and documents?`
      : `Remove all-organisation access for ${admin.name} (${admin.email})? Their original organisation memberships will remain unchanged.`;
    if (!window.confirm(description)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      setAdmins(await setGlobalAdminAccess(admin.id, enabled));
      setNotice(enabled ? `All-organisation access enabled for ${admin.name}. They can refresh Customer organisations to see every organisation.` : `All-organisation access removed for ${admin.name}. Original organisation access is unchanged.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t confirm this access change. Reload to check its saved state before retrying.");
    } finally { setBusy(false); }
  };

  return <Card>
    <CardHeader>
      <CardTitle className="font-heading text-2xl">Group Admin access</CardTitle>
      <CardDescription>Owner only. Enable full Group Admin access across all existing and future organisations for a selected existing Group Admin. This includes every pub, staff management, stock, prices and documents. It does not give permission to grant this access to others or create organisations.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      {!admins.length && <p className="text-sm text-muted-foreground">No Group Admin accounts yet. Invite and approve the person as a Group Admin in an organisation first.</p>}
      {admins.map((admin) => <div key={admin.id} className="flex items-center justify-between gap-4 rounded-md border border-border p-3">
        <div className="min-w-0 space-y-1">
          <p className="break-words text-sm font-semibold">{admin.name}</p>
          <p className="break-all text-xs text-muted-foreground">{admin.email}</p>
          <Label htmlFor={`global-access-${admin.id}`} className="text-xs">Access all organisations</Label>
          <p className="text-xs text-muted-foreground">{admin.enabled ? "All existing and future organisations" : "Assigned organisations only"}</p>
        </div>
        <Switch id={`global-access-${admin.id}`} checked={admin.enabled} disabled={busy} onCheckedChange={(checked) => changeAccess(admin, checked)} />
      </div>)}
      <p className="text-xs leading-5 text-muted-foreground">Turning this off restores the person’s original organisation roles and pub assignments. Saved records are not changed. Other open sessions are checked again on their next server request.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
    </CardContent>
  </Card>;
}
