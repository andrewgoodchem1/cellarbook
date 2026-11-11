"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, ClipboardCheck, Droplets, FileText, Users, Building2, Mail } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";

type UsagePeriod = "month" | "all";

interface AccountDashboardViewProps {
  today: string;
  isOwner: boolean;
  feedbackHref: string | null;
}

function isInPeriod(date: string, period: UsagePeriod, today: string) {
  if (period === "all") return true;
  const cutoff = new Date(`${today}T00:00:00.000Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 29);
  return date >= cutoff.toISOString().slice(0, 10) && date <= today;
}

const helpResources = [
  {
    title: "Receive supplier deliveries",
    description: "Add delivery notes, review the extracted lines, match products, and confirm stock updates.",
    href: "/inbox",
    label: "Open document inbox",
    icon: FileText,
  },
  {
    title: "Count stock and plan orders",
    description: "Record a full or spot count, compare stock with par, and review suggested orders.",
    href: "/stock-take",
    label: "Open stock take",
    icon: ClipboardCheck,
  },
  {
    title: "Record wastage and line cleaning",
    description: "Log product wastage, keep draught-line cleaning up to date, and review the reports.",
    href: "/wastage",
    label: "Open wastage and cleaning",
    icon: Droplets,
  },
  {
    title: "Set up your team",
    description: "Manage pub access and invite staff from the people and access area.",
    href: "/team",
    label: "Open people and access",
    icon: Users,
  },
];

export default function AccountDashboardView({ today, isOwner, feedbackHref }: AccountDashboardViewProps) {
  const { data, operations, groupName, role } = useCellarBook();
  const [period, setPeriod] = useState<UsagePeriod>("month");
  const metrics = useMemo(() => {
    const approvedDocuments = data.documents.filter((document) =>
      document.status === "Approved" && isInPeriod(document.date, period, today),
    ).length;
    const completedCounts = data.counts.filter((count) =>
      count.status === "Complete" && isInPeriod(count.date, period, today),
    ).length;
    const wastageEntries = operations.wastage.filter((record) => isInPeriod(record.date, period, today)).length;
    return [
      { label: "Pubs you can access", value: data.sites.length, icon: Building2, detail: "Current access" },
      { label: "Active teammates", value: data.users.filter((member) => member.status === "Active").length, icon: Users, detail: "Current team" },
      { label: "Reconciled documents", value: approvedDocuments, icon: FileText, detail: period === "month" ? "Last 30 days" : "All time" },
      { label: "Completed stocktakes", value: completedCounts, icon: ClipboardCheck, detail: period === "month" ? "Last 30 days" : "All time" },
      { label: "Wastage entries", value: wastageEntries, icon: Droplets, detail: period === "month" ? "Last 30 days" : "All time" },
    ];
  }, [data.counts, data.documents, data.sites.length, data.users, operations.wastage, period, today]);

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Account & help</p>
          <h2 className="mt-1 font-heading text-3xl tracking-tight">Your CellarBook, at a glance</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Usage for {groupName}. Numbers reflect the records and pubs your role can access.</p>
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Usage period">
          <Button type="button" variant={period === "month" ? "default" : "outline"} aria-pressed={period === "month"} onClick={() => setPeriod("month")}>Last 30 days</Button>
          <Button type="button" variant={period === "all" ? "default" : "outline"} aria-pressed={period === "all"} onClick={() => setPeriod("all")}>All time</Button>
          {isOwner && <Button nativeButton={false} render={<Link href="/owner/groups" />}>All pub groups<ArrowUpRight size={15} /></Button>}
        </div>
      </section>

      <section aria-labelledby="usage-heading">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Usage</p>
            <h3 id="usage-heading" className="mt-1 font-heading text-2xl">The work your team has recorded</h3>
          </div>
          <p className="text-xs text-muted-foreground">{period === "month" ? "Activity from the last 30 days" : "Saved activity across all time"}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metrics.map(({ label, value, icon: Icon, detail }) => (
            <Card key={label} className="gap-2 border-border bg-card py-4 shadow-none">
              <CardHeader className="flex flex-row items-center justify-between gap-3 px-4 pb-0">
                <CardDescription className="text-xs">{label}</CardDescription>
                <Icon size={16} className="shrink-0 text-primary" />
              </CardHeader>
              <CardContent className="px-4">
                <p className="font-heading text-3xl tabular-nums">{value.toLocaleString("en-GB")}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{detail}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="help-heading" className="space-y-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Help for the team</p>
          <h3 id="help-heading" className="mt-1 font-heading text-2xl">Quick guides for everyday work</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {helpResources.map(({ title, description, href, label, icon: Icon }) => (
            <Card key={title} className="border-border bg-card shadow-none">
              <CardHeader className="flex flex-row items-start gap-3 space-y-0">
                <span className="grid size-9 shrink-0 place-items-center rounded-sm bg-secondary text-primary"><Icon size={17} /></span>
                <div className="min-w-0">
                  <CardTitle className="font-heading text-xl">{title}</CardTitle>
                  <CardDescription className="mt-1 leading-5">{description}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pl-[60px]">
                <Link href={href} className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                  {label}<ArrowUpRight size={14} />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Mail size={18} className="mt-0.5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">Have feedback?</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {feedbackHref ? "Send a note straight to the CellarBook team." : "The feedback email hasn’t been set up yet."}
              </p>
            </div>
          </div>
          {feedbackHref ? (
            <Button nativeButton={false} variant="outline" render={<a href={feedbackHref} />}>
              Send feedback<ArrowUpRight size={15} />
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled>Send feedback</Button>
          )}
        </div>
      </section>

      <section aria-labelledby="faq-heading" className="space-y-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Troubleshooting</p>
          <h3 id="faq-heading" className="mt-1 font-heading text-2xl">Common questions</h3>
        </div>
        <Accordion className="border-y border-border">
          <AccordionItem value="document-review">
            <AccordionTrigger>Why isn’t a delivery included in reconciled documents?</AccordionTrigger>
            <AccordionContent>Only documents marked Approved count as reconciled. Open the document inbox, review any unmatched lines, then confirm the document to post its stock changes.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="stock-count">
            <AccordionTrigger>What should I do when a stocktake looks wrong?</AccordionTrigger>
            <AccordionContent>Check that you selected the right pub and count type, then review the counted quantities and saved date. Use the stock ledger to compare the latest movements before recording a correction.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="pub-access">
            <AccordionTrigger>Why can’t I see a pub or team member?</AccordionTrigger>
            <AccordionContent>Your totals reflect the pubs and records your role can access. Ask a Group Admin to review your pub assignments or team permissions in People & access.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="billing">
            <AccordionTrigger>Where can I manage the group subscription?</AccordionTrigger>
            <AccordionContent>Subscription controls aren’t connected yet, so CellarBook doesn’t have plan or renewal details to show. Your saved stock and usage records remain available.</AccordionContent>
          </AccordionItem>
        </Accordion>
      </section>

      <Card className="border-border bg-muted/40 shadow-none">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-start gap-3">
            <BookOpen size={18} className="mt-0.5 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold">Subscription management isn’t active yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Your group’s stock and usage features remain available. Billing controls can be added later.</p>
            </div>
          </div>
          <span className="shrink-0 rounded-sm border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground">{role}</span>
        </CardContent>
      </Card>
    </div>
  );
}
