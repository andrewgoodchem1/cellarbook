import { count, desc, eq } from "drizzle-orm";
import { redirect, notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, Building2, ClipboardCheck, FileText, Users, Droplets } from "lucide-react";

import { cellarGroup, cellarMembership, cellarWorkspace } from "@/db/schema";
import { db } from "@/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getUser } from "@/lib/auth";
import { normaliseCellarPayload } from "@/lib/cellar-workspace";

export default async function OwnerGroupsPage() {
  const user = await getUser();
  if (!user) redirect("/login?next=%2Fowner%2Fgroups");

  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  if (!ownerEmail || !user.emailVerified || user.email.trim().toLowerCase() !== ownerEmail) notFound();

  const [groups, memberships] = await Promise.all([
    db.select({
      id: cellarGroup.id,
      name: cellarGroup.name,
      createdAt: cellarGroup.createdAt,
      payload: cellarWorkspace.payload,
    }).from(cellarGroup)
      .leftJoin(cellarWorkspace, eq(cellarWorkspace.groupId, cellarGroup.id))
      .orderBy(desc(cellarGroup.createdAt)),
    db.select({ groupId: cellarMembership.groupId, total: count() })
      .from(cellarMembership)
      .groupBy(cellarMembership.groupId),
  ]);

  const memberCounts = new Map(memberships.map((membership) => [membership.groupId, membership.total]));
  const summaries = groups.map((group) => {
    const { data, operations } = normaliseCellarPayload(group.payload);
    return {
      ...group,
      pubs: data.sites.length,
      teammates: memberCounts.get(group.id) ?? 0,
      reconciled: data.documents.filter((document) => document.status === "Approved").length,
      stocktakes: data.counts.filter((stocktake) => stocktake.status === "Complete").length,
      wastage: operations.wastage.length,
    };
  });
  const totals = summaries.reduce((total, group) => ({
    groups: total.groups + 1,
    pubs: total.pubs + group.pubs,
    teammates: total.teammates + group.teammates,
  }), { groups: 0, pubs: 0, teammates: 0 });

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Building2 size={17} /></span>
            <div className="min-w-0">
              <p className="font-heading text-xl leading-none">CellarBook</p>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Owner view</p>
            </div>
          </div>
          <a href="/account" className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft size={15} /> Account
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-7 sm:px-6 sm:py-10">
        <section className="border-b border-border pb-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Across every pub group</p>
          <h1 className="mt-1 font-heading text-3xl tracking-tight sm:text-4xl">Group overview</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">See the groups and activity CellarBook has saved, all in one place.</p>
        </section>

        <section aria-label="Group totals" className="grid gap-3 sm:grid-cols-3">
          {[
            { label: "Pub groups", value: totals.groups, icon: Building2 },
            { label: "Pubs", value: totals.pubs, icon: Building2 },
            { label: "Team memberships", value: totals.teammates, icon: Users },
          ].map(({ label, value, icon: Icon }) => (
            <Card key={label} className="gap-2 border-border bg-card py-4 shadow-none">
              <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 pb-0">
                <CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle>
                <Icon size={16} className="text-primary" />
              </CardHeader>
              <CardContent className="px-4"><p className="font-heading text-3xl tabular-nums">{value.toLocaleString("en-GB")}</p></CardContent>
            </Card>
          ))}
        </section>

        <Card className="gap-0 border-border bg-muted/40 py-0 shadow-none">
          <CardContent className="flex items-start gap-3 p-4 sm:p-5">
            <BadgeCheck size={18} className="mt-0.5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">Subscription controls aren’t connected</p>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">Billing was skipped, so plans and renewal dates aren’t available in this overview.</p>
            </div>
          </CardContent>
        </Card>

        <section aria-labelledby="groups-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Saved group records</p>
              <h2 id="groups-heading" className="mt-1 font-heading text-2xl">All pub groups</h2>
            </div>
            <p className="text-xs text-muted-foreground">Activity counts reflect saved records only.</p>
          </div>

          {summaries.length === 0 ? (
            <div className="border-y border-border py-12 text-center">
              <p className="font-heading text-xl">No pub groups yet</p>
              <p className="mt-1 text-sm text-muted-foreground">New groups will appear here when they’re created.</p>
            </div>
          ) : (
            <div className="divide-y divide-border border-y border-border">
              {summaries.map((group) => (
                <article key={group.id} className="py-5">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                    <h3 className="min-w-0 truncate font-heading text-xl">{group.name}</h3>
                    <p className="shrink-0 text-xs text-muted-foreground">Joined {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(group.createdAt)}</p>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      { label: "Pubs", value: group.pubs, icon: Building2 },
                      { label: "Team members", value: group.teammates, icon: Users },
                      { label: "Reconciled documents", value: group.reconciled, icon: FileText },
                      { label: "Completed stocktakes", value: group.stocktakes, icon: ClipboardCheck },
                      { label: "Wastage entries", value: group.wastage, icon: Droplets },
                    ].map(({ label, value, icon: Icon }) => (
                      <div key={label} className="min-w-0">
                        <dt className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Icon size={13} className="shrink-0" /> <span className="truncate">{label}</span></dt>
                        <dd className="mt-1 pl-5 text-lg font-semibold tabular-nums">{value.toLocaleString("en-GB")}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
