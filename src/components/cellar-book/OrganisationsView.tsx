"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { createCellarGroup, switchCellarOrganisation } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendVerificationEmail } from "@/lib/auth-client";
import type { Role } from "@/lib/cellar-data";

interface Organisation { id: string; name: string; role: Role }

export default function OrganisationsView({ organisations, activeId, canCreate, ownerNeedsVerification, memberEmail, memberId, initialName }: {
  organisations: Organisation[];
  activeId: string | null;
  canCreate: boolean;
  ownerNeedsVerification: boolean;
  memberEmail: string;
  memberId: string;
  initialName: string;
}) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verificationNotice, setVerificationNotice] = useState("");

  const openOrganisation = async (id: string, destination: "/" | "/sites" | "/inbox" = "/") => {
    setBusy(true);
    setError("");
    try {
      await switchCellarOrganisation(id);
      // Discard cached pages/providers from the previous organisation.
      window.location.replace(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t open this organisation.");
      setBusy(false);
    }
  };
  const createOrganisation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await createCellarGroup(name);
      if (result.error) { setError(result.error); setBusy(false); return; }
      window.location.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn’t create this organisation.");
      setBusy(false);
    }
  };

  return <main className="mx-auto min-h-dvh max-w-3xl space-y-6 bg-background px-4 py-10 text-foreground sm:px-6">
    <div className="flex items-start justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">CellarBook</p><h1 className="mt-2 font-heading text-3xl">Customer organisations</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Each organisation has its own pubs, staff, stock and paperwork. Access is checked separately for every organisation.</p></div>
      {activeId && <Button nativeButton={false} variant="outline" render={<Link href="/" />}>Back</Button>}
    </div>
    {error && <p role="alert" className="rounded-md border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
    <section aria-label="Your organisations" className="space-y-3">
      {!organisations.length && <p className="text-sm text-muted-foreground">You haven’t joined an organisation yet. Create your first one or use an invitation from its admin.</p>}
      {organisations.map((organisation) => <Card key={organisation.id} className="py-4"><CardContent className="flex flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center"><div className="flex min-w-0 items-center gap-3"><Building2 className="shrink-0 text-primary" size={20} /><div className="min-w-0"><h2 className="break-words font-heading text-xl">{organisation.name}</h2><p className="text-xs text-muted-foreground">{organisation.role}{organisation.id === activeId ? " · Current organisation" : ""}</p></div></div><div className="flex shrink-0 flex-wrap gap-2"><Button disabled={busy} variant={organisation.id === activeId ? "outline" : "default"} onClick={() => openOrganisation(organisation.id)}>Open</Button><Button disabled={busy} variant="outline" onClick={() => openOrganisation(organisation.id, "/sites")}>Pubs</Button><Button disabled={busy} variant="outline" onClick={() => openOrganisation(organisation.id, "/inbox")}>Documents</Button></div></CardContent></Card>)}
    </section>
    {ownerNeedsVerification && <div className="space-y-3 rounded-md border border-warning/25 bg-warning/5 p-4 text-sm leading-6">
      <p>To add customer organisations, verify your owner email or ask the deployment administrator to bind your account ID below using CELLARBOOK_OWNER_USER_ID. That configuration enables organisation creation without email delivery; it does not mark your email verified or unlock the separate master overview. Existing organisation access is unchanged.</p>
      <Button variant="outline" disabled={busy} onClick={async () => {
        setBusy(true);
        setError("");
        try {
          const result = await sendVerificationEmail({ email: memberEmail, callbackURL: "/organisations" });
          if (result.error) setError(result.error.message || "Couldn’t request confirmation.");
          else setVerificationNotice("Confirmation requested. If email delivery is connected, check your inbox and spam folder.");
        } catch { setError("Couldn’t request confirmation. Try again shortly."); }
        finally { setBusy(false); }
      }}>Request confirmation email</Button>
      {verificationNotice && <p role="status">{verificationNotice}</p>}
    </div>}
    <section className="space-y-2 rounded-md border border-border p-4 text-sm"><h2 className="font-semibold">Your account ID</h2><code className="block select-all break-all rounded-sm bg-muted p-2">{memberId}</code><p className="text-xs leading-5 text-muted-foreground">Only the deployment administrator can grant customer-organisation creation by setting CELLARBOOK_OWNER_USER_ID to this exact ID. Never use another person’s ID. Existing customer organisations require their Group Admin to invite you; this does not grant access to other customers automatically.</p></section>
    {canCreate && <Card><CardHeader><CardTitle className="font-heading text-2xl">Add an organisation</CardTitle><CardDescription>Start an empty customer workspace. You’ll be its Group Admin and can add pubs and invite its staff. No records are copied from another organisation.</CardDescription></CardHeader><CardContent><form onSubmit={createOrganisation} className="space-y-4"><div className="space-y-2"><Label htmlFor="organisation-name">Organisation name</Label><Input id="organisation-name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={80} placeholder="Customer or pub group name" /></div><Button type="submit" disabled={busy}>{busy ? "Please wait…" : "Create organisation"}</Button></form></CardContent></Card>}
  </main>;
}
