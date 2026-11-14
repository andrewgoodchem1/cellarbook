"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { acceptCellarInvite } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSession } from "@/lib/auth-client";

export default function InviteAcceptanceView({ token }: { token: string }) {
  const { data: session, isPending } = useSession();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const userId = session?.user?.id;
  const check = useCallback(async () => {
    if (!userId || !token) return;
    setBusy(true);
    setError("");
    try {
      const result = await acceptCellarInvite(token);
      if (result.status === "joined") { window.location.replace("/"); return; }
      setStatus("Your request is waiting for a Group Admin. You do not have pub access yet. Ask your admin to approve you in People & access, then check again here. Do not create a pub group.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "This invitation couldn’t be checked."); }
    finally { setBusy(false); }
  }, [token, userId]);
  const loginHref = `/login?next=${encodeURIComponent(`/invite/accept?token=${encodeURIComponent(token)}`)}`;
  return <main className="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground"><Card className="w-full max-w-md"><CardHeader><CardTitle className="font-heading text-3xl">Join your pub group</CardTitle><CardDescription>Use the exact email address your admin invited. Registering creates your login, not a new pub group.</CardDescription></CardHeader><CardContent className="space-y-4">
    {!token && <p role="alert">This invitation is missing its private token. Ask your admin for the full link.</p>}
    {isPending && <p>Checking your account…</p>}
    {!isPending && !userId && token && <Button nativeButton={false} render={<Link href={loginHref} />}>Sign in or register to request access</Button>}
    {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    {status && <p role="status" className="text-sm leading-6">{status}</p>}
    {userId && token && <Button disabled={busy} onClick={() => void check()}>{busy ? "Checking…" : status ? "Check admin approval" : "Request access from admin"}</Button>}
  </CardContent></Card></main>;
}
