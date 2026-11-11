"use client";

import { useState } from "react";
import { Download, LockKeyhole, MailPlus, ShieldCheck, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { roles, type Role, type TeamMember } from "@/lib/cellar-data";
import { downloadCsv, siteName as getSeedSiteName } from "@/lib/cellar-utils";
import { toast } from "sonner";

export default function TeamView() {
  const { data, role: activeRole, canDo, inviteUser, updateUserRole, removeUser } = useCellarBook();
  const sites = data.sites;
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.name ?? getSeedSiteName(id);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [removalTarget, setRemovalTarget] = useState<TeamMember | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("Bar Supervisor");
  const [assignedSites, setAssignedSites] = useState<string[]>(["leeds"]);
  const canViewTeam = canDo("view-team");
  const canManage = canDo("manage-users");

  if (!canViewTeam) return <section className="mx-auto grid min-h-[54vh] max-w-lg place-items-center rounded-md border border-border bg-card p-8 text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-muted-foreground"><LockKeyhole size={20} /></span><h2 className="mt-4 font-heading text-2xl">Team directory is private</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Your role can’t view other team members. Ask a Group Admin to change this role’s access if needed.</p></div></section>;

  const submitInvite = () => {
    if (!name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || assignedSites.length === 0) {
      toast.error("Check the invite details", { description: "Add a name, a valid email and at least one assigned pub." });
      return;
    }
    inviteUser({ id: `u-${Date.now()}`, name: name.trim(), email: email.trim().toLowerCase(), role: inviteRole, sites: assignedSites, lastActive: "Not yet active", status: "Invited" });
    setInviteOpen(false);
    setName(""); setEmail(""); setAssignedSites(["leeds"]);
    toast.success("Invite added to the team roster", { description: "Email delivery isn’t connected in this demo, so no invitation email was sent." });
  };

  const exportUsers = () => downloadCsv("cellarbook-team.csv", [["Name", "Email", "Role", "Assigned sites", "Last active", "Status"], ...data.users.map((user) => [user.name, user.email, user.role, user.sites.map(siteName).join("; "), user.lastActive, user.status])]);
  const confirmRemoval = () => {
    if (!removalTarget) return;
    if (!removeUser(removalTarget.id)) {
      toast.error("The last Group Admin can’t be removed", { description: "Invite or promote another Group Admin first." });
      return;
    }
    toast.success(`${removalTarget.name} removed from the team`, { description: "Past stock counts and document activity keep the name recorded at the time." });
    setRemovalTarget(null);
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">People &amp; access</p><p className="mt-1 max-w-[64ch] text-sm leading-6 text-muted-foreground">Give each person only the sites and actions they need. The role selector previews what each level can see.</p></div><div className="flex gap-2">{canManage && <><Button variant="outline" className="h-9 gap-2" onClick={exportUsers}><Download size={15} /> Export CSV</Button><Button className="h-9 gap-2" onClick={() => setInviteOpen(true)}><MailPlus size={15} /> Invite a person</Button></>}</div></section>
      <section className="overflow-hidden rounded-md border border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Copper Kettle Group</p><h3 className="mt-1 font-heading text-[22px]">Team roster <span className="ml-1 text-sm font-sans text-muted-foreground">{data.users.length} people</span></h3></div><Users size={18} className="text-primary" /></div>
        <div className="hidden overflow-x-auto md:block">
          <Table className="min-w-[920px]">
            <TableHeader>
              <TableRow className="bg-muted/45 hover:bg-muted/45">
                <TableHead className="pl-5">Person</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Assigned sites</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="w-14 text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="max-w-[280px] pl-5"><span className="block truncate text-sm font-semibold">{user.name}</span><span className="block truncate text-xs text-muted-foreground">{user.email}</span></TableCell>
                  <TableCell>
                    {canManage ? (
                    <Select value={user.role} onValueChange={(value) => { if (value) { updateUserRole(user.id, value as Role); toast.success(`${user.name} is now ${value}`); } }}>
                      <SelectTrigger aria-label={`Change ${user.name}'s role`} className="h-8 w-[170px]"><SelectValue /></SelectTrigger>
                      <SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
                    </Select>
                    ) : <span className="text-sm">{user.role}</span>}
                  </TableCell>
                  <TableCell className="max-w-[240px] truncate text-xs text-muted-foreground">{user.sites.map(siteName).join(", ")}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{user.lastActive}</TableCell>
                  <TableCell><span className={`rounded-sm px-2 py-1 text-[10px] font-semibold ${user.status === "Active" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{user.status}</span></TableCell>
                  {canManage && <TableCell className="text-right"><Button variant="ghost" size="icon" aria-label={`Remove ${user.name} from team`} onClick={() => setRemovalTarget(user)}><Trash2 size={15} /></Button></TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="divide-y divide-border md:hidden">{data.users.map((user) => <article key={user.id} className="flex min-w-0 items-start gap-3 p-4"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-bold text-primary">{user.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold">{user.name}</p><p className="truncate text-xs text-muted-foreground">{user.email}</p></div><span className={`shrink-0 rounded-sm px-2 py-1 text-[9px] font-semibold ${user.status === "Active" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{user.status}</span></div>{canManage ? <div className="mt-3"><Select value={user.role} onValueChange={(value) => { if (value) { updateUserRole(user.id, value as Role); toast.success(`${user.name} is now ${value}`); } }}><SelectTrigger aria-label={`Change ${user.name}'s role`} className="h-8 w-full"><SelectValue /></SelectTrigger><SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div> : <p className="mt-2 text-xs text-muted-foreground">{user.role}</p>}<div className="mt-2 flex min-w-0 items-center justify-between gap-2"><p className="min-w-0 truncate text-[10px] text-muted-foreground">{user.sites.map(siteName).join(", ")} · {user.lastActive}</p>{canManage && <Button variant="ghost" className="h-10 shrink-0 gap-2 px-2 text-destructive" aria-label={`Remove ${user.name} from team`} onClick={() => setRemovalTarget(user)}><Trash2 size={14} /> Remove</Button>}</div></div></article>)}</div>
        <div className="flex items-center gap-2 border-t border-border bg-muted/25 px-4 py-3 text-[10px] text-muted-foreground sm:px-5"><ShieldCheck size={13} className="text-primary" /> Role changes preview access in this browser; this demo doesn’t identify individual teammates.</div>
      </section>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle className="font-heading text-2xl">Invite a teammate</DialogTitle><DialogDescription>Choose their role and pub access. They’ll appear in the roster as invited.</DialogDescription></DialogHeader><div className="space-y-4"><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="invite-name">Full name</Label><Input id="invite-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Alex Taylor" /></div><div className="space-y-1.5"><Label htmlFor="invite-email">Email address</Label><Input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="alex@example.co.uk" /></div></div><div className="space-y-1.5"><Label htmlFor="invite-role">Access role</Label><Select value={inviteRole} onValueChange={(value) => value && setInviteRole(value as Role)}><SelectTrigger id="invite-role" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{roles.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div><div><p className="mb-2 text-sm font-medium">Assigned pubs</p><div className="grid gap-2 sm:grid-cols-3">{sites.map((site) => <label key={site.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2.5 text-xs"><Checkbox checked={assignedSites.includes(site.id)} onCheckedChange={(checked) => setAssignedSites((current) => checked === true ? [...current, site.id] : current.filter((id) => id !== site.id))} /><span className="min-w-0 truncate" title={`${site.name} · ${site.town}`}>{site.name} · {site.town}</span></label>)}</div></div><p className="rounded-md border border-info/25 bg-info/5 p-3 text-[11px] leading-5 text-muted-foreground">This preview records the invitation but does not send email.</p></div><DialogFooter><Button variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button><Button onClick={submitInvite} className="gap-2"><MailPlus size={15} /> Add to roster</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={Boolean(removalTarget)} onOpenChange={(open) => { if (!open) setRemovalTarget(null); }}><DialogContent className="max-w-md"><DialogHeader><DialogTitle className="font-heading text-2xl">Remove {removalTarget?.name ?? "teammate"}?</DialogTitle><DialogDescription>This removes them from the team roster. Past stock counts and document activity will keep the name recorded at the time.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setRemovalTarget(null)}>Cancel</Button><Button variant="destructive" onClick={confirmRemoval} className="gap-2"><Trash2 size={15} /> Remove person</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
