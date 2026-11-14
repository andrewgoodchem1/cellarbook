"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import {
  AlertCircle,
  Archive,
  ArrowDownToLine,
  Beer,
  BarChart3,
  Building2,
  ChevronDown,
  ClipboardCheck,
  BookOpen,
  Droplets,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Search,
  Settings2,
  ShieldCheck,
  Store,
  Truck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { CellarBookProvider, useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import type { CellarSnapshot } from "@/lib/cellar-workspace";
import { signOut } from "@/lib/auth-client";
import { toast } from "sonner";

const navigation = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/inbox", label: "Document inbox", icon: FileText },
  { href: "/ledger", label: "Stock ledger", icon: Archive },
  { href: "/stock-take", label: "Stock take", icon: ClipboardCheck, action: "stock-take" as const },
  { href: "/wastage", label: "Wastage & cleaning", icon: Droplets },
  { href: "/reports", label: "Reports", icon: BarChart3, action: "view-prices" as const },
  { href: "/suppliers", label: "Suppliers", icon: Truck },
  { href: "/products", label: "Products", icon: Package },
  { href: "/recipes", label: "Cocktail recipes", icon: BookOpen },
  { href: "/sites", label: "Sites", icon: Store, action: "view-sites" as const },
  { href: "/team", label: "People & access", icon: Users, action: "view-team" as const },
  { href: "/settings", label: "Settings", icon: Settings2, action: "view-settings" as const },
  { href: "/organisations", label: "Organisations", icon: Building2 },
  { href: "/account", label: "Account & help", icon: BookOpen },
];

const pageTitles: Record<string, string> = {
  "/": "Overview",
  "/inbox": "Document inbox",
  "/ledger": "Stock ledger",
  "/stock-take": "Stock take",
  "/wastage": "Wastage & cleaning",
  "/reports": "Reports",
  "/suppliers": "Suppliers",
  "/products": "Products",
  "/recipes": "Cocktail recipes",
  "/sites": "Sites",
  "/team": "People & access",
  "/settings": "Settings",
  "/organisations": "Organisations",
  "/account": "Account & help",
};

export default function CellarBookShell({ children, snapshot }: { children: React.ReactNode; snapshot: CellarSnapshot }) {
  return (
    <CellarBookProvider key={`${snapshot.groupId}:${snapshot.memberId}:${snapshot.role}:${snapshot.allowedSiteIds.join(",")}`} snapshot={snapshot}>
      <WorkspaceFrame>{children}</WorkspaceFrame>
      <Toaster position="bottom-right" richColors />
    </CellarBookProvider>
  );
}

function WorkspaceFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data, role, siteId, allowedSiteIds, memberName, memberEmail, groupName, setSiteId, canDo, saveStatus, retrySave } = useCellarBook();
  const sites = data.sites;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const pendingCount = data.documents.filter((document) => document.status === "Needs review").length;
  const openCredits = data.documents.filter((document) => document.type === "Credit note" && document.status !== "Approved").length;
  const isPricesHidden = !canDo("view-prices");
  const filteredDocs = search.trim().length > 1
    ? data.documents.filter((document) => {
      const supplierName = data.suppliers.find((supplier) => supplier.id === document.supplierId)?.name ?? "";
      return (siteId === "group" || document.siteId === siteId) && `${document.number} ${supplierName} ${document.type}`.toLowerCase().includes(search.toLowerCase());
    }).slice(0, 4)
    : [];

  const allowedSites = sites.filter((site) => allowedSiteIds.includes(site.id));
  const visibleSiteIds = allowedSites.map((site) => site.id);
  const siteOptions = role === "Group Admin" ? [{ id: "group", name: "All sites", town: "Group" }, ...sites] : allowedSites;
  const selectedSite = siteOptions.find((site) => site.id === siteId);

  const handleSiteChange = (value: string | null) => {
    if (!value) return;
    if (value === "group" && role !== "Group Admin") {
      setSiteId(visibleSiteIds[0] ?? "");
      return;
    }
    if (saveStatus !== "saved") { toast.error("Wait for Saved before changing pub."); return; }
    if (value !== siteId && !window.confirm("Change pub? Open form fields will reset. Save or copy anything you still need before continuing.")) return;
    setSiteId(value);
  };

  const renderNav = (mobile = false) => (
    <nav aria-label="Main navigation" className="space-y-1">
      {navigation.filter(({ action }) => action !== "view-team" || canDo("view-team")).map(({ href, label, icon: Icon, action }) => {
        const locked = action ? !canDo(action) : false;
        const active = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={locked ? pathname : href}
            aria-disabled={locked}
            title={locked ? `Unavailable for ${role}` : undefined}
            onClick={(event) => {
              if (href === "/organisations" && saveStatus !== "saved") {
                event.preventDefault();
                toast.error("Save your changes before switching organisations", { description: "Wait for Saved, or retry the failed save first." });
                return;
              }
              if (locked) {
                event.preventDefault();
                toast.error(`${label} is locked for ${role}`, { description: "Ask a Group Admin if you need access to this area." });
              } else if (mobile) setMobileOpen(false);
            }}
            className={`group flex min-h-10 items-center gap-3 rounded-md px-3 text-sm ${active && !locked ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"} ${locked ? "cursor-not-allowed opacity-45" : ""}`}
          >
            <Icon size={17} strokeWidth={1.7} />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {locked && <ShieldCheck size={14} aria-hidden="true" />}
            {label === "Document inbox" && pendingCount > 0 && <span className="rounded-sm bg-[var(--brass)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--green-950)]">{pendingCount}</span>}
          </Link>
        );
      })}
    </nav>
  );

  const siteSelector = (
    <Select value={siteId} onValueChange={handleSiteChange}>
      <SelectTrigger aria-label="Select pub site" className="h-9 w-full border-transparent bg-transparent px-2 text-sidebar-foreground hover:bg-sidebar-accent focus-visible:ring-sidebar-ring">
        <Building2 size={15} />
        <span className="min-w-0 flex-1 truncate text-left">{selectedSite ? `${selectedSite.name}${selectedSite.town !== "Group" ? ` · ${selectedSite.town}` : ""}` : "Select pub site"}</span>
      </SelectTrigger>
      <SelectContent align="start">
        {siteOptions.map((site) => <SelectItem value={site.id} key={site.id}>{site.name}{site.town !== "Group" ? ` · ${site.town}` : ""}</SelectItem>)}
      </SelectContent>
    </Select>
  );

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <div className="flex h-[76px] items-center gap-3 border-b border-sidebar-border px-5">
          <span className="flex size-9 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground"><Beer size={18} strokeWidth={1.8} /></span>
          <div className="min-w-0">
            <p className="font-heading text-[22px] leading-none tracking-tight">CellarBook</p>
            <p className="mt-1 truncate text-[10px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/50">{groupName}</p>
          </div>
        </div>
        <div className="px-3 pt-4">
          <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-foreground/45">Your site</p>
          {siteSelector}
        </div>
        <div className="mt-5 px-3">
          <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-foreground/45">Workspace</p>
          {renderNav()}
        </div>
        <div className="mt-auto space-y-4 p-4">
          <div className="rounded-md border border-sidebar-border bg-white/[0.04] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold"><ArrowDownToLine size={14} className="text-[var(--brass)]" /> Stock to review</div>
            <p className="mt-1 text-xs leading-5 text-sidebar-foreground/55">{pendingCount} documents need a match or approval.</p>
            <Link href="/inbox" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brass)] hover:underline">Open inbox <ChevronDown size={13} className="-rotate-90" /></Link>
          </div>
          <div className="flex items-center gap-2 border-t border-sidebar-border pt-3 text-xs text-sidebar-foreground/65"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-[10px] font-semibold text-white">{memberName.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><span className="min-w-0 flex-1 truncate">{memberName}</span><Button variant="ghost" size="icon" className="size-8 text-sidebar-foreground hover:bg-white/10" aria-label="Sign out" onClick={async () => { await signOut(); router.push("/login"); router.refresh(); }}><LogOut size={15} /></Button></div>
        </div>
      </aside>

      <div className="min-h-dvh lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex min-h-[76px] items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger render={<Button aria-label="Open navigation" variant="outline" size="icon" className="shrink-0 lg:hidden" />}><Menu size={18} /></SheetTrigger>
            <SheetContent side="left" showCloseButton={false} className="w-[min(85vw,320px)] gap-0 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
              <div className="flex items-center justify-between border-b border-sidebar-border px-5 py-5">
                <SheetTitle className="font-heading text-2xl">CellarBook</SheetTitle>
                <Button variant="ghost" size="icon" aria-label="Close navigation" onClick={() => setMobileOpen(false)}><X size={18} /></Button>
              </div>
              <div className="px-3 pt-4"><p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-foreground/45">Your site</p>{siteSelector}</div>
              <div className="mt-5 px-3"><p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-foreground/45">Workspace</p>{renderNav(true)}</div>
            </SheetContent>
          </Sheet>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-muted-foreground">{groupName} <span className="mx-1.5">/</span> {pageTitles[pathname] ?? "Document"}</p>
            <h1 className="truncate font-heading text-[27px] leading-tight tracking-tight sm:text-[30px]">{pageTitles[pathname] ?? "Document details"}</h1>
          </div>
          <div role="status" className="shrink-0 text-xs text-muted-foreground">
            {saveStatus === "saved" ? "Saved" : saveStatus === "saving" ? "Saving…" : <Button variant="outline" size="sm" onClick={retrySave}>Retry save</Button>}
          </div>
          <div className="relative hidden w-[min(27vw,270px)] md:block">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search documents and suppliers"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setShowSearch(true); }}
              onFocus={() => setShowSearch(true)}
              onBlur={() => window.setTimeout(() => setShowSearch(false), 150)}
              placeholder="Search documents…"
              className="h-9 border-border bg-card pl-9 text-sm"
            />
            {showSearch && filteredDocs.length > 0 && <div className="absolute top-11 right-0 left-0 z-50 overflow-hidden rounded-md border border-border bg-popover p-1 shadow-lg">{filteredDocs.map((document) => <Link key={document.id} href={`/documents/${document.id}`} className="block rounded px-3 py-2 text-sm hover:bg-muted"><span className="font-medium">{document.number}</span><span className="ml-2 text-muted-foreground">{data.suppliers.find((supplier) => supplier.id === document.supplierId)?.name}</span></Link>)}</div>}
            {showSearch && search.length > 1 && filteredDocs.length === 0 && <div className="absolute top-11 right-0 left-0 z-50 rounded-md border border-border bg-popover px-3 py-2 text-sm text-muted-foreground shadow-lg">No matching documents</div>}
          </div>
          <Button variant="ghost" size="icon" aria-label={`${openCredits} credit notes need review`} className="relative shrink-0" onClick={() => toast.info(`${pendingCount} documents need attention`, { description: `${openCredits} credit notes are still open.` })}>
            <AlertCircle size={18} />
            {pendingCount > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full border-2 border-background bg-[var(--brass)]" />}
          </Button>
          <div className="hidden min-w-0 sm:block"><p className="max-w-[150px] truncate text-xs font-semibold">{memberName}</p><p className="max-w-[150px] truncate text-[10px] text-muted-foreground">{role} · {memberEmail}</p></div>
          <Button variant="outline" size="icon" className="shrink-0 sm:hidden" aria-label="Sign out" onClick={async () => { await signOut(); router.push("/login"); router.refresh(); }}><LogOut size={16} /></Button>
        </header>
        <main className="mx-auto min-w-0 max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8"><div key={siteId}>{children}</div></main>
        {isPricesHidden && <div className="fixed right-4 bottom-4 z-10 hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs font-medium shadow-sm sm:flex"><ShieldCheck size={14} className="text-primary" /> Quantities-only view</div>}
      </div>
    </div>
  );
}
