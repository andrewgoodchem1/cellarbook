"use client";

import { useState } from "react";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parForSite, productLabel, productUnitLabel, type Product } from "@/lib/cellar-data";
import { toast } from "sonner";

function ParEntry({ product, siteId, siteName }: { product: Product; siteId: string; siteName: string }) {
  const { updateSitePar } = useCellarBook();
  const [value, setValue] = useState(product.parBySite?.[siteId] === undefined ? "" : String(product.parBySite[siteId]));
  return <div className="flex flex-wrap items-end gap-2 border-t border-border py-2"><div className="min-w-40 flex-1"><Label htmlFor={`own-par-${siteId}-${product.id}`}>{productLabel(product)} · {product.pack}</Label><p className="text-xs text-muted-foreground">{siteName} · current target {parForSite(product, siteId)} {productUnitLabel(product)} · default {product.par}</p></div><Input id={`own-par-${siteId}-${product.id}`} aria-label={`${productLabel(product)} par at ${siteName}`} type="number" min="0" step="any" value={value} placeholder="Use default" onChange={(event) => setValue(event.target.value)} className="w-28" /><Button variant="outline" size="sm" onClick={() => { if (updateSitePar(product.id, siteId, value.trim() === "" ? null : Number(value))) toast.success("Pub par updated", { description: "Wait for Saved. Other pubs and the default target are unchanged." }); else toast.error("Enter a valid non-negative target for an assigned pub."); }}>Save par</Button></div>;
}

export default function SiteParLevels() {
  const { data, role, siteId, allowedSiteIds } = useCellarBook();
  const [query, setQuery] = useState("");
  if (!["Group Admin", "Site Manager"].includes(role)) return null;
  const sites = data.sites.filter((site) => allowedSiteIds.includes(site.id) && (siteId === "group" || site.id === siteId));
  return <details className="rounded-md border border-border bg-card p-4" aria-label="Own pub par levels"><summary className="cursor-pointer text-sm font-semibold">Set my pub’s par levels</summary><p className="mt-2 text-xs text-muted-foreground">Site Managers can set targets for their assigned pubs independently of catalogue-edit or price access. Blank means use the default; zero means no target. This does not change stock, prices or other pubs.</p><div className="my-3 space-y-1"><Label htmlFor="own-par-search">Find a product to set its par</Label><Input id="own-par-search" type="search" placeholder="Search name or size…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="max-h-96 overflow-y-auto">{sites.map((site) => <section key={site.id}><h3 className="mb-2 text-sm font-semibold">{site.name}</h3>{data.products.filter((product) => !product.archived && !product.recipeId && `${productLabel(product)} ${product.pack}`.toLowerCase().includes(query.toLowerCase()) && data.suppliers.some((supplier) => supplier.id === product.supplierId && !supplier.archived && supplier.sites.includes(site.id))).map((product) => <ParEntry key={`${site.id}:${product.id}:${product.parBySite?.[site.id]}`} product={product} siteId={site.id} siteName={site.name} />)}</section>)}</div></details>;
}
