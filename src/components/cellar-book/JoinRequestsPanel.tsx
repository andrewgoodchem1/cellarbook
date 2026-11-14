"use client";

import { useCallback, useEffect, useState } from "react";
import { listCellarJoinRequests, reviewCellarJoinRequest } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";

type Request = Awaited<ReturnType<typeof listCellarJoinRequests>>[number];
export default function JoinRequestsPanel({ groupId, sites, onApproved }: { groupId: string; sites: Array<{ id: string; name: string }>; onApproved: (roster: Awaited<ReturnType<typeof reviewCellarJoinRequest>>) => void }) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<Request | null>(null);
  const load = useCallback(async () => {
    try { setRequests(await listCellarJoinRequests(groupId)); setError(""); }
    catch { setError("Couldn’t load join requests. Ask the owner to check that the join-request database migration is installed."); }
  }, [groupId]);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void listCellarJoinRequests(groupId).then((rows) => {
        if (active) { setRequests(rows); setError(""); }
      }).catch(() => {
        if (active) setError("Couldn’t load join requests. Ask the owner to check that the database migration is installed.");
      });
    };
    refresh();
    const interval = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [groupId]);
  const decide = async (request: Request, approve: boolean) => {
    setBusy(true);
    setError("");
    try {
      const roster = await reviewCellarJoinRequest(groupId, request.id, approve);
      setReviewing(null);
      await load();
      onApproved(roster);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn’t review this request."); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3 rounded-md border border-border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-heading text-xl">Staff waiting for approval</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Requests don’t grant access. Confirm the person’s identity by phone or in person before approving, especially when email is unverified.</p></div><Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>Refresh requests</Button></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!requests.length && !error && <p className="text-sm text-muted-foreground">No pending requests. Staff must open their private invitation and sign in to request access.</p>}
    {requests.map((request) => <article key={request.id} className="min-w-0 space-y-2 rounded-md border border-border p-3"><p className="break-words font-medium">{request.name} · {request.email}</p><p className="text-xs text-muted-foreground">{request.emailVerified ? "Email verified" : "Email NOT verified — check identity independently"} · {request.role}</p><p className="text-xs text-muted-foreground">Assigned pubs: {request.siteIds.map((id) => sites.find((site) => site.id === id)?.name ?? "Removed pub").join(", ")}</p><p className="text-xs text-muted-foreground">Account created {new Date(request.accountCreatedAt).toLocaleString()} · Requested {new Date(request.requestedAt).toLocaleString()}</p><div className="flex flex-wrap gap-2"><Button disabled={busy} size="sm" onClick={() => setReviewing(request)}>Review approval</Button><Button disabled={busy} size="sm" variant="outline" onClick={() => { if (window.confirm("Reject this request and cancel its invitation link?")) void decide(request, false); }}>Reject & cancel invitation</Button></div></article>)}
    {reviewing && <div role="alert" className="space-y-3 rounded-md border border-warning bg-warning/5 p-4"><p className="break-words text-sm">Approve <strong>{reviewing.name} ({reviewing.email})</strong> with the invitation’s current role and pubs? This grants access even without email verification. Confirm their identity independently first. Approval does not verify their email.</p><div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void decide(reviewing, true)}>I checked their identity — approve access</Button><Button disabled={busy} variant="outline" onClick={() => setReviewing(null)}>Cancel</Button></div></div>}
  </section>;
}
