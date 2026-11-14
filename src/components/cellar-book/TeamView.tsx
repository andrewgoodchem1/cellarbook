"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Copy, Download, LockKeyhole, MailPlus, ShieldCheck, Trash2, Users } from "lucide-react";

import JoinRequestsPanel from "@/components/cellar-book/JoinRequestsPanel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { roles, type Role, type TeamMember } from "@/lib/cellar-data";
import { downloadCsv } from "@/lib/cellar-utils";
import { toast } from "sonner";

function toggleSite(current: string[], siteId: string, checked: boolean): string[] {
  return checked ? [...new Set([...current, siteId])] : current.filter((id) => id !== siteId);
}

export default function TeamView() {
  const { data, siteId, groupId, role: activeRole, canDo, memberId, inviteUser, refreshTeam, updateUserRole, removeUser } = useCellarBook();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [removalTarget, setRemovalTarget] = useState<TeamMember | null>(null);
  const [inviteResult, setInviteResult] = useState<{ inviteUrl: string; email: string; emailSent: boolean } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("Bar Supervisor");
  const [assignedSites, setAssignedSites] = useState<string[]>([]);
  const [editRole, setEditRole] = useState<Role>("Bar Supervisor");
  const [editSites, setEditSites] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const sites = data.sites.filter((site) => siteId === "group" || site.id === siteId);
  const canViewTeam = canDo("view-team");
  const canManage = canDo("manage-users");
  const siteName = (id: string) => sites.find((site) => site.id === id)?.name ?? "Unassigned pub";
  const staff = useMemo(() => data.users.filter((person) => siteId === "group" || person.sites.includes(siteId)).sort((left, right) => left.name.localeCompare(right.name)), [data.users, siteId]);

  if (!canViewTeam) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><LockKeyhole size={20} /></span><h2 className="mt-4 font-heading text-2xl">Team directory is private</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Your role can’t view other staff accounts. Ask a Group Admin if you need different access.</p></div></section>;

  const startEdit = async (person: TeamMember) => {
    setBusy(true);
    try {
      const roster = await refreshTeam();
      const latest = roster.find((item) => item.id === person.id)
        ?? roster.find((item) => item.email.toLowerCase() === person.email.toLowerCase());
      if (!latest) {
        toast.error("This person is no longer on the team", { description: "The roster has been refreshed. Invite them again if they need access." });
        return;
      }
      setEditingMember(latest);
      setEditRole(latest.role);
      setEditSites(latest.sites);
    } catch (error) {
      toast.error("Couldn’t refresh staff access", { description: error instanceof Error ? error.message : "Try again shortly." });
    } finally {
      setBusy(false);
    }
  };

  const submitInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !assignedSites.length) {
      toast.error("Check the invitation", { description: "Add a name, a valid email and at least one assigned pub." });
      return;
    }
    setBusy(true);
    try {
      const result = await inviteUser({ name: name.trim(), email: email.trim().toLowerCase(), role: inviteRole, sites: assignedSites });
      setInviteOpen(false);
      setName("");
      setEmail("");
      setAssignedSites([]);
      setInviteResult({ inviteUrl: result.inviteUrl, email: email.trim(), emailSent: result.emailSent });
    } catch (error) {
      toast.error("Invitation not sent", { description: error instanceof Error ? error.message : "Try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  const saveMember = async () => {
    if (!editingMember || !editSites.length) {
      toast.error("Choose at least one pub for this staff account.");
      return;
    }
    setBusy(true);
    try {
      await updateUserRole(editingMember.id, editRole, editSites);
      setEditingMember(null);
      toast.success("Staff access updated");
    } catch (error) {
      toast.error("Access wasn’t updated", { description: error instanceof Error ? error.message : "Try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoval = async () => {
    if (!removalTarget) return;
    setBusy(true);
    try {
      if (await removeUser(removalTarget.id)) {
        toast.success(removalTarget.status === "Invited" ? "Invitation cancelled" : "Staff access removed");
        setRemovalTarget(null);
      }
    } catch (error) {
      toast.error("Staff access wasn’t removed", { description: error instanceof Error ? error.message : "Try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  const copyInviteLink = async () => {
    if (!inviteResult) return;
    try {
      await navigator.clipboard.writeText(inviteResult.inviteUrl);
      toast.success("Invitation link copied");
    } catch {
      toast.error("Couldn’t copy the link", { description: "Select the invitation link and copy it manually." });
    }
  };

  const exportUsers = () => downloadCsv("cellarbook-team.csv", [["Name", "Email", "Role", "Assigned pubs", "Status"], ...staff.map((person) => [person.name, person.email, person.role, person.sites.map(siteName).join("; "), person.status])]);

  return (
    <div className="space-y-6">
      {activeRole === "Group Admin" && <JoinRequestsPanel groupId={groupId} sites={sites} onApproved={refreshTeam} />}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">People & access</p><h2 className="mt-1 font-heading text-3xl tracking-tight">Your staff</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Each person signs in with their own account. Roles and assigned pubs control what they can see and change.</p></div>
        {canManage && <div className="flex flex-wrap gap-2"><Button variant="outline" className="gap-2" onClick={exportUsers}><Download size={15} /> Export roster</Button><Button className="gap-2" onClick={() => { setAssignedSites(sites.slice(0, 1).map((site) => site.id)); setInviteOpen(true); }} disabled={!sites.length}><MailPlus size={15} /> Invite staff</Button></div>}
      </section>

      {canManage && <section className="grid gap-3 sm:grid-cols-3"><div className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Staff accounts</p><p className="mt-1 font-heading text-3xl">{staff.filter((person) => person.status === "Active").length}</p></div><div className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Invitations waiting</p><p className="mt-1 font-heading text-3xl">{staff.filter((person) => person.status === "Invited").length}</p></div><div className="rounded-md border border-border bg-card p-4"><p className="text-xs text-muted-foreground">Your access</p><p className="mt-1 truncate text-sm font-semibold">{activeRole}</p><p className="mt-1 text-[11px] text-muted-foreground">Managed by your pub group</p></div></section>}

      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-5"><div><h3 className="flex items-center gap-2 font-heading text-xl"><Users size={17} /> Staff roster</h3><p className="mt-1 text-xs text-muted-foreground">{staff.length} {staff.length === 1 ? "person" : "people"} with pub access</p></div><ShieldCheck size={18} className="text-primary" /></div>
        {staff.length === 0 ? <div className="p-8 text-center"><p className="font-medium">No staff accounts yet</p><p className="mt-1 text-sm text-muted-foreground">Invite a manager or stock taker to share this ledger.</p></div> : <>
          <div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Role</TableHead><TableHead>Assigned pubs</TableHead><TableHead>Status</TableHead>{canManage && <TableHead className="text-right">Access</TableHead>}</TableRow></TableHeader><TableBody>{staff.map((person) => <TableRow key={person.id}><TableCell><p className="font-medium">{person.name}</p><p className="text-xs text-muted-foreground">{person.email}</p></TableCell><TableCell>{person.role}</TableCell><TableCell className="max-w-[280px] truncate">{person.sites.map(siteName).join(", ") || "No pubs assigned"}</TableCell><TableCell><span className={`rounded-sm px-2 py-1 text-[10px] font-semibold ${person.status === "Active" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{person.status}</span></TableCell>{canManage && <TableCell className="text-right">{person.id !== memberId && <div className="flex justify-end gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => void startEdit(person)}>Manage</Button><Button variant="ghost" size="icon" aria-label={`Remove ${person.name}`} onClick={() => setRemovalTarget(person)}><Trash2 size={15} className="text-destructive" /></Button></div>}</TableCell>}</TableRow>)}</TableBody></Table></div>
          <div className="divide-y divide-border md:hidden">{staff.map((person) => <article key={person.id} className="flex min-w-0 items-start gap-3 p-4"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-bold text-primary">{person.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold">{person.name}</p><p className="truncate text-xs text-muted-foreground">{person.email}</p></div><span className={`shrink-0 rounded-sm px-2 py-1 text-[9px] font-semibold ${person.status === "Active" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{person.status}</span></div><p className="mt-2 text-xs font-medium">{person.role}</p><p className="mt-1 text-[10px] text-muted-foreground">{person.sites.map(siteName).join(", ") || "No pubs assigned"}</p>{canManage && person.id !== memberId && <div className="mt-3 flex gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => void startEdit(person)}>Manage access</Button><Button variant="ghost" size="icon" aria-label={`Remove ${person.name}`} onClick={() => setRemovalTarget(person)}><Trash2 size={15} className="text-destructive" /></Button></div>}</div></article>)}</div>
        </>}
        <div className="flex items-center gap-2 border-t border-border bg-muted/25 px-4 py-3 text-[10px] text-muted-foreground sm:px-5"><ShieldCheck size={13} className="text-primary" /> Pub assignments and role permissions are checked whenever shared records are opened or changed.</div>
      </section>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}><DialogContent className="max-w-lg"><form onSubmit={submitInvite}><DialogHeader><DialogTitle className="font-heading text-2xl">Invite a teammate</DialogTitle><DialogDescription>Share their private invitation link. They register with the invited email and request access; a Group Admin then approves them below.</DialogDescription></DialogHeader><div className="mt-5 space-y-4"><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="invite-name">Full name</Label><Input id="invite-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex Taylor" required maxLength={100} /></div><div className="space-y-1.5"><Label htmlFor="invite-email">Email address</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="alex@example.co.uk" required /></div></div><div className="space-y-1.5"><Label htmlFor="invite-role">Access role</Label><Select value={inviteRole} onValueChange={(value) => value && setInviteRole(value as Role)}><SelectTrigger id="invite-role" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div><div><p className="mb-2 text-sm font-medium">Assigned pubs</p><div className="grid gap-2 sm:grid-cols-2">{sites.map((site) => <label key={site.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2.5 text-xs"><Checkbox checked={assignedSites.includes(site.id)} onCheckedChange={(checked) => setAssignedSites((current) => toggleSite(current, site.id, checked === true))} /><span className="min-w-0 truncate">{site.name} · {site.town}</span></label>)}</div></div></div><DialogFooter className="mt-5"><Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button><Button type="submit" disabled={busy || !sites.length} className="gap-2"><MailPlus size={15} /> {busy ? "Sending…" : "Send invitation"}</Button></DialogFooter></form></DialogContent></Dialog>

      <Dialog open={Boolean(inviteResult)} onOpenChange={(open) => { if (!open) setInviteResult(null); }}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">{inviteResult?.emailSent ? "Invitation sent" : "Invitation link ready"}</DialogTitle><DialogDescription>{inviteResult?.emailSent ? `We emailed ${inviteResult.email}. You can also share this link directly.` : `The invitation is saved, but the email didn’t go through. Share this link with ${inviteResult?.email}; it expires in seven days.`}</DialogDescription></DialogHeader><div className="mt-4 space-y-2"><Label htmlFor="invite-share-link">Private invitation link</Label><Input id="invite-share-link" readOnly value={inviteResult?.inviteUrl ?? ""} onFocus={(event) => event.currentTarget.select()} /></div><DialogFooter className="mt-5"><Button variant="outline" onClick={() => setInviteResult(null)}>Done</Button><Button className="gap-2" onClick={copyInviteLink}><Copy size={15} /> Copy link</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(editingMember)} onOpenChange={(open) => { if (!open) setEditingMember(null); }}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">Manage staff access</DialogTitle><DialogDescription>Choose the role and pubs this account can use.</DialogDescription></DialogHeader><div className="mt-5 space-y-4"><div className="space-y-1.5"><Label htmlFor="member-role">Access role</Label><Select value={editRole} onValueChange={(value) => value && setEditRole(value as Role)}><SelectTrigger id="member-role" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div><div><p className="mb-2 text-sm font-medium">Assigned pubs</p><div className="grid gap-2 sm:grid-cols-2">{sites.map((site) => <label key={site.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2.5 text-xs"><Checkbox checked={editSites.includes(site.id)} onCheckedChange={(checked) => setEditSites((current) => toggleSite(current, site.id, checked === true))} /><span className="min-w-0 truncate">{site.name} · {site.town}</span></label>)}</div></div></div><DialogFooter className="mt-5"><Button variant="outline" onClick={() => setEditingMember(null)}>Cancel</Button><Button onClick={saveMember} disabled={busy || !sites.length}>Save access</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(removalTarget)} onOpenChange={(open) => { if (!open) setRemovalTarget(null); }}><DialogContent className="max-w-md"><DialogHeader><DialogTitle className="font-heading text-2xl">{removalTarget?.status === "Invited" ? "Cancel this invitation?" : `Remove ${removalTarget?.name ?? "staff member"}?`}</DialogTitle><DialogDescription>{removalTarget?.status === "Invited" ? "The invitation link will no longer work." : "They’ll lose access to the shared stock book. Their past activity remains recorded."}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setRemovalTarget(null)}>Keep access</Button><Button variant="destructive" onClick={confirmRemoval} disabled={busy} className="gap-2"><Trash2 size={15} /> {busy ? "Removing…" : "Remove access"}</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
