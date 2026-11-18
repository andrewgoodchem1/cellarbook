"use client";

import { cocktailIngredientCost, cocktailsPerMeasure, premixMlPerCocktail } from "@/lib/cellar-cocktail-portions";
import { formatQuantity } from "@/lib/cellar-utils";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckCircle2, PackagePlus, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import ProductCategorySelectOptions, { getProductCategorySelectItems } from "@/components/cellar-book/ProductCategorySelectOptions";
import { useCellarBook } from "@/components/cellar-book/CellarBookProvider";
import { cocktailPremixYieldMl, stockUnitVolumeMl, type CocktailRecipe, type RecipeIngredient } from "@/lib/cellar-data";
import { money, siteName } from "@/lib/cellar-utils";
import { toast } from "sonner";

interface IngredientDraft {
  key: string;
  productId: string;
  quantityMl: string;
}

function blankIngredient(key: string): IngredientDraft {
  return { key, productId: "", quantityMl: "" };
}

function formatMl(value: number) {
  return formatQuantity(value);
}

function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date);
}

export default function CocktailRecipesView() {
  const { data, role, siteId, ready, canDo, saveCocktailRecipe, deleteCocktailRecipe, recordCocktailBatch, recordCocktailServings, allowedSiteIds } = useCellarBook();
  const [name, setName] = useState("Sex on the Beach Mix");
  const [measureMl, setMeasureMl] = useState("100");
  const [cocktailsPerPour, setCocktailsPerPour] = useState("2");
  const [premixLines, setPremixLines] = useState<IngredientDraft[]>([
    { key: "example-vodka", productId: "", quantityMl: "250" },
    { key: "example-archers", productId: "", quantityMl: "250" },
    { key: "example-cordial", productId: "", quantityMl: "125" },
  ]);
  const [serveLines, setServeLines] = useState<IngredientDraft[]>([
    blankIngredient("example-orange"),
    blankIngredient("example-grenadine"),
  ]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recipeToDelete, setRecipeToDelete] = useState<CocktailRecipe | null>(null);
  const [servingCounts, setServingCounts] = useState<Record<string, string>>({});
  const [productionSiteId, setProductionSiteId] = useState("");
  const [kind, setKind] = useState<"cocktail" | "shot">("cocktail");

  const visibleSites = data.sites.filter((site) => allowedSiteIds.includes(site.id));
  const activeSiteId = siteId !== "group" && allowedSiteIds.includes(siteId)
    ? siteId
    : visibleSites.some((site) => site.id === productionSiteId)
      ? productionSiteId
      : visibleSites[0]?.id ?? "";
  const activeSite = visibleSites.find((site) => site.id === activeSiteId);
  const canEdit = role === "Group Admin" && canDo("edit");
  const canViewPrices = canDo("view-prices");
  const canDeleteRecipe = role === "Group Admin" && canEdit;
  const canRecord = role !== "Bar Staff" && canDo("record-wastage");
  const recipes = data.cocktailRecipes ?? [];
  const measuredProducts = useMemo(
    () => data.products.filter((product) => !product.archived && !product.recipeId && stockUnitVolumeMl(product) !== undefined),
    [data.products],
  );
  const premixYield = cocktailPremixYieldMl({ premixIngredients: premixLines.map((line) => ({ productId: line.productId, quantityMl: Number(line.quantityMl) || 0 })) }, data.products);
  const individualPremix = Number(cocktailsPerPour) > 0 ? Number(measureMl) / Number(cocktailsPerPour) : 0;
  const serveVolume = individualPremix + (kind === "shot" ? [] : serveLines).reduce((total, line) => total + (Number(line.quantityMl) || 0), 0);

  const setIngredientLine = (section: "premix" | "serve", index: number, field: keyof Omit<IngredientDraft, "key">, value: string) => {
    const update = section === "premix" ? setPremixLines : setServeLines;
    update((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [field]: value } : line));
  };

  const costPerServe = (recipe: CocktailRecipe) => cocktailIngredientCost(recipe, data.products);

  const resetEditor = (useExample = false) => {
    setKind("cocktail");
    setName(useExample ? "Sex on the Beach Mix" : "");
    setMeasureMl("100");
    setCocktailsPerPour("2");
    setPremixLines(useExample ? [
      { key: crypto.randomUUID(), productId: "", quantityMl: "250" },
      { key: crypto.randomUUID(), productId: "", quantityMl: "250" },
      { key: crypto.randomUUID(), productId: "", quantityMl: "125" },
    ] : [blankIngredient(crypto.randomUUID())]);
    setServeLines(useExample ? [blankIngredient(crypto.randomUUID()), blankIngredient(crypto.randomUUID())] : [blankIngredient(crypto.randomUUID())]);
    setEditingId(null);
  };

  const editRecipe = (recipe: CocktailRecipe) => {
    setKind(recipe.kind ?? "cocktail");
    setName(recipe.name);
    setMeasureMl(String(recipe.measureMl));
    setCocktailsPerPour(String(cocktailsPerMeasure(recipe)));
    setPremixLines(recipe.premixIngredients.map((line, index) => ({ key: `premix-${recipe.id}-${index}`, productId: line.productId, quantityMl: String(line.quantityMl) })));
    setServeLines(recipe.servingIngredients.map((line, index) => ({ key: `serve-${recipe.id}-${index}`, productId: line.productId, quantityMl: String(line.quantityMl) })));
    setEditingId(recipe.id);
  };

  const saveRecipe = () => {
    const validLines = (lines: IngredientDraft[]) => lines.length > 0 && lines.every((line) => {
      const quantity = Number(line.quantityMl);
      return measuredProducts.some((product) => product.id === line.productId)
        && Number.isFinite(quantity)
        && quantity > 0;
    });
    const portion = Number(measureMl);
    const cocktails = Number(cocktailsPerPour);
    if (!name.trim() || !validLines(premixLines) || (kind === "cocktail" && !validLines(serveLines)) || !Number.isFinite(portion) || portion <= 0 || !Number.isInteger(cocktails) || cocktails < 1 || cocktails > 20) {
      toast.error("Complete each recipe measure", { description: "Choose a stock item and enter a quantity for every premix and serving ingredient." });
      return;
    }
    if (premixYield <= 0) {
      toast.error("Add a premix quantity above zero.");
      return;
    }
    const recipe: CocktailRecipe = {
      id: editingId ?? crypto.randomUUID(),
      name: name.trim(),
      kind,
      premixYieldMl: premixYield,
      premixIngredients: premixLines.map((line): RecipeIngredient => ({ productId: line.productId, quantityMl: Number(line.quantityMl) })),
      measureMl: portion,
      cocktailsPerMeasure: kind === "shot" ? 1 : cocktails,
      servingIngredients: (kind === "shot" ? [] : serveLines).map((line): RecipeIngredient => ({ productId: line.productId, quantityMl: Number(line.quantityMl) })),
      premixStockMlBySite: recipes.find((item) => item.id === editingId)?.premixStockMlBySite ?? {},
      batches: recipes.find((item) => item.id === editingId)?.batches ?? [],
      serves: recipes.find((item) => item.id === editingId)?.serves ?? [],
    };
    if (!saveCocktailRecipe(recipe)) {
      toast.error("This role can’t save cocktail recipes.");
      return;
    }
    toast.success(editingId ? "Recipe updated" : "Recipe saved", { description: "The batch yield is calculated from the premix measures." });
    resetEditor();
  };

  const removeRecipe = () => {
    if (!recipeToDelete) return;
    if (!deleteCocktailRecipe(recipeToDelete.id)) {
      toast.error("Couldn’t delete this recipe.");
      return;
    }
    toast.success(`${recipeToDelete.name} deleted`, { description: "Its cocktail mix is removed from active products; past wastage records remain." });
    if (editingId === recipeToDelete.id) resetEditor();
    setRecipeToDelete(null);
  };

  const makeBatch = (recipe: CocktailRecipe) => {
    if (!activeSiteId) {
      toast.error("Choose a pub before making a batch.");
      return;
    }
    if (recordCocktailBatch(recipe.id, activeSiteId)) toast.success(`${recipe.name} batch recorded`, { description: `${formatMl(recipe.premixYieldMl)} ml added at ${siteName(activeSiteId, data.sites)}; ingredient stock has been reduced.` });
    else toast.error("Not enough ingredient stock to make this batch", { description: `Check the measured stock at ${siteName(activeSiteId, data.sites)}.` });
  };

  const recordServes = (recipe: CocktailRecipe) => {
    const count = Number(servingCounts[recipe.id] ?? "1");
    if (!activeSiteId || !Number.isInteger(count) || count <= 0) {
      toast.error("Enter a whole number of serves and choose a pub.");
      return;
    }
    if (recordCocktailServings(recipe.id, activeSiteId, count)) toast.success(`${count} ${count === 1 ? "serve" : "serves"} recorded`, { description: `Premix and mixer stock have been reduced at ${siteName(activeSiteId, data.sites)}.` });
    else toast.error("Not enough premix or mixer stock", { description: "Check the prepared mix and ingredient stock at this pub." });
  };

  if (!ready) return <div className="animate-pulse space-y-4"><div className="h-24 rounded-md bg-muted" /><div className="h-72 rounded-md bg-muted" /></div>;

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Bar recipes</p>
          <h2 className="mt-1 font-heading text-3xl tracking-tight">Mix once. Pour consistently.</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Build a premix from measured stock items, set its pour size, then add the fresh mixers for each finished cocktail.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {siteId === "group" && <div className="w-48 space-y-1"><Label htmlFor="recipe-pub" className="text-xs">Make drinks at</Label><Select value={activeSiteId} onValueChange={(value) => value && setProductionSiteId(value)}><SelectTrigger id="recipe-pub"><SelectValue placeholder="Choose a pub" /></SelectTrigger><SelectContent>{visibleSites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}</SelectContent></Select></div>}
          {canEdit && <Button variant="outline" className="gap-2" onClick={() => resetEditor()}><Plus size={15} /> New blank recipe</Button>}
        </div>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
        <section className="overflow-hidden rounded-md border border-border bg-card">
          <div className="border-b border-border px-4 py-3 sm:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Recipe editor</p>
            <h3 className="mt-1 font-heading text-2xl">{editingId ? "Edit recipe" : "Create a premix and serve"}</h3>
            <p className="mt-1 text-sm text-muted-foreground">The premix yield updates from its ingredient quantities. Post-mix measures use the saved syrup ratio for poured yield and cost.</p>
          </div>
          <div className="space-y-5 p-4 sm:p-5">
            <div className="space-y-1.5"><Label htmlFor="recipe-kind">Recipe type</Label><Select value={kind} disabled={!canEdit} onValueChange={(value) => { if (value === "cocktail" || value === "shot") { setKind(value); if (value === "shot") { setCocktailsPerPour("1"); setMeasureMl("25"); if (!editingId) setName("Mystery shot"); } } }}><SelectTrigger id="recipe-kind" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="cocktail">Cocktail · premix plus mixers</SelectItem><SelectItem value="shot">Mystery shot · premix only, no mixer</SelectItem></SelectContent></Select></div>
            <div className="space-y-1.5"><Label htmlFor="recipe-name">Recipe name</Label><Input id="recipe-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Sex on the Beach Mix" disabled={!canEdit} /></div>
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="text-sm font-semibold">Premix ingredients</p><p className="text-xs text-muted-foreground">Measured in millilitres per batch.</p></div><p className="rounded-sm bg-secondary px-3 py-1.5 text-xs font-semibold tabular-nums">Batch yield · {formatMl(premixYield)} ml</p></div>
              {premixLines.map((line, index) => (
                <div key={line.key} className="cellar-recipe-ingredient grid min-w-0 grid-cols-[minmax(0,1fr)_44px] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_110px_44px]">
                  <div className="col-span-full min-w-0 space-y-1 sm:col-span-1"><Label htmlFor={`premix-product-${line.key}`} className="text-xs">Stock item</Label><Select value={line.productId} items={getProductCategorySelectItems(measuredProducts)} onValueChange={(value) => value && setIngredientLine("premix", index, "productId", value)} disabled={!canEdit}><SelectTrigger id={`premix-product-${line.key}`} className="w-full"><SelectValue placeholder="Choose stock item" /></SelectTrigger><SelectContent><ProductCategorySelectOptions products={measuredProducts} /></SelectContent></Select></div>
                  <div className="space-y-1"><Label htmlFor={`premix-quantity-${line.key}`} className="text-xs">Amount · ml</Label><Input id={`premix-quantity-${line.key}`} type="number" min="1" step="1" inputMode="numeric" value={line.quantityMl} onChange={(event) => setIngredientLine("premix", index, "quantityMl", event.target.value)} placeholder="250" disabled={!canEdit} /></div>
                  {canEdit && <Button type="button" variant="ghost" size="icon" aria-label="Remove premix ingredient" disabled={premixLines.length === 1} onClick={() => setPremixLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={15} /></Button>}
                </div>
              ))}
              {canEdit && <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setPremixLines((current) => [...current, blankIngredient(crypto.randomUUID())])}><Plus size={14} /> Add premix ingredient</Button>}
            </div>
            <div className="grid gap-3 rounded-sm border border-border bg-muted/25 p-3 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-end">
              <div className="space-y-1.5"><Label htmlFor="recipe-measure">Premix per pour / deal · ml</Label><Input id="recipe-measure" type="number" min="1" step="1" value={measureMl} onChange={(event) => setMeasureMl(event.target.value)} disabled={!canEdit} /></div>
              <div className="space-y-1.5"><Label htmlFor="recipe-cocktails-per-pour">Drinks / shots per pour / deal</Label><Input id="recipe-cocktails-per-pour" type="number" min="1" max="20" step="1" value={cocktailsPerPour} onChange={(event) => setCocktailsPerPour(event.target.value)} disabled={!canEdit || kind === "shot"} /><p className="text-xs leading-5 text-muted-foreground">{formatMl(Number(measureMl) || 0)} ml makes {cocktailsPerPour || "0"} {kind === "shot" ? "shots" : "cocktails"} · {formatMl(individualPremix)} ml premix each. About {formatQuantity(individualPremix > 0 ? Math.floor(premixYield / individualPremix) : 0)} {kind === "shot" ? "shots" : "cocktails"} per batch.</p></div>
            </div>
            <div className="space-y-3">
              <div><p className="text-sm font-semibold">Ingredients added per individual cocktail</p><p className="text-xs text-muted-foreground">Enter mixers for ONE cocktail, not the two-cocktail deal. These amounts are not divided again.</p></div>
              {kind === "shot" && <p className="rounded border border-border p-3 text-sm">Premix-only shot. No mixer is added or deducted. Set the shot measure above; wastage uses one full configured measure.</p>}
              {(kind === "shot" ? [] : serveLines).map((line, index) => (
                <div key={line.key} className="cellar-recipe-ingredient grid min-w-0 grid-cols-[minmax(0,1fr)_44px] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_110px_44px]">
                  <div className="col-span-full min-w-0 space-y-1 sm:col-span-1"><Label htmlFor={`serve-product-${line.key}`} className="text-xs">Mixer / garnish</Label><Select value={line.productId} items={getProductCategorySelectItems(measuredProducts)} onValueChange={(value) => value && setIngredientLine("serve", index, "productId", value)} disabled={!canEdit}><SelectTrigger id={`serve-product-${line.key}`} className="w-full"><SelectValue placeholder="Choose stock item" /></SelectTrigger><SelectContent><ProductCategorySelectOptions products={measuredProducts} /></SelectContent></Select></div>
                  <div className="space-y-1"><Label htmlFor={`serve-quantity-${line.key}`} className="text-xs">Amount · ml</Label><Input id={`serve-quantity-${line.key}`} type="number" min="1" step="1" value={line.quantityMl} onChange={(event) => setIngredientLine("serve", index, "quantityMl", event.target.value)} placeholder="Set amount" disabled={!canEdit} /></div>
                  {canEdit && <Button type="button" variant="ghost" size="icon" aria-label="Remove serving ingredient" disabled={serveLines.length === 1} onClick={() => setServeLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={15} /></Button>}
                </div>
              ))}
              {canEdit && kind !== "shot" && <Button type="button" variant="outline" size="sm" className="gap-2" onClick={() => setServeLines((current) => [...current, blankIngredient(crypto.randomUUID())])}><Plus size={14} /> Add serve ingredient</Button>}
              <p className="text-xs text-muted-foreground">Finished drink volume: {formatMl(serveVolume)} ml using the amounts entered above.</p>
            </div>
            {canEdit ? <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4"><Button variant="outline" onClick={() => resetEditor(true)}>Load Sex on the Beach example</Button><Button className="gap-2" onClick={saveRecipe}><Save size={15} /> {editingId ? "Save changes" : "Save recipe"}</Button></div> : <p className="rounded-sm bg-muted p-3 text-sm text-muted-foreground">This role can view recipes but can’t change them.</p>}
            {measuredProducts.length === 0 && <p className="text-sm text-muted-foreground">Add liquid stock items with bottle or container volume before building a recipe. <Link href="/products" className="font-semibold text-primary underline underline-offset-4">Open Products</Link></p>}
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Saved recipes</p><h3 className="mt-1 font-heading text-2xl">Ready for service</h3></div><span className="rounded-sm bg-secondary px-2.5 py-1 text-xs font-semibold tabular-nums">{formatQuantity(recipes.length)}</span></div>
          {recipes.length ? recipes.map((recipe) => {
            const premixStock = recipe.premixStockMlBySite[activeSiteId] ?? 0;
            const servesAvailable = Math.floor(premixStock / premixMlPerCocktail(recipe));
            const currentYield = cocktailPremixYieldMl(recipe, data.products);
            const batchCount = recipe.batches.filter((batch) => batch.siteId === activeSiteId).length;
            const recentBatch = recipe.batches.find((batch) => batch.siteId === activeSiteId);
            const productName = (productId: string) => data.products.find((product) => product.id === productId)?.name ?? "Removed product";
            return (
              <article key={recipe.id} className="overflow-hidden rounded-md border border-border bg-card">
                <div className="flex items-start justify-between gap-3 border-b border-border p-4">
                  <div className="min-w-0"><h4 className="truncate font-heading text-xl">{recipe.name}</h4>{recipe.kind === "shot" && <p className="text-xs font-semibold">Premix-only shot · no mixer</p>}<p className="mt-1 text-xs text-muted-foreground">{formatMl(currentYield)} ml batch · {formatMl(recipe.measureMl)} ml pour makes {cocktailsPerMeasure(recipe)} {recipe.kind === "shot" ? "shot" : "cocktails"} · {formatMl(premixMlPerCocktail(recipe))} {recipe.kind === "shot" ? "ml premix per shot" : "ml premix per cocktail"}</p></div>
                  {(canEdit || canDeleteRecipe) && <div className="flex shrink-0 items-center"><Button variant="ghost" size="icon" aria-label={`Edit ${recipe.name}`} disabled={!canEdit} onClick={() => editRecipe(recipe)}><Pencil size={15} /></Button>{canDeleteRecipe && <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive" aria-label={`Delete ${recipe.name}`} onClick={() => setRecipeToDelete(recipe)}><Trash2 size={15} /></Button>}</div>}
                </div>
                <div className="space-y-4 p-4">
                  <div className="space-y-2"><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Premix</p>{recipe.premixIngredients.map((ingredient, index) => <div key={`${ingredient.productId}-${index}`} className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{productName(ingredient.productId)}</span><span className="shrink-0 tabular-nums">{formatMl(ingredient.quantityMl)} ml</span></div>)}</div>
                  <div className="space-y-2 border-t border-border pt-3"><p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Per individual cocktail</p><div className="flex justify-between gap-3 text-sm"><span>Premix</span><span>{formatMl(premixMlPerCocktail(recipe))} ml</span></div>{recipe.servingIngredients.map((ingredient, index) => <div key={`${ingredient.productId}-${index}`} className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate">{productName(ingredient.productId)}</span><span className="shrink-0 tabular-nums">{formatMl(ingredient.quantityMl)} ml</span></div>)}</div>
                  <div className="grid grid-cols-2 gap-2 rounded-sm bg-muted/35 p-3"><div><p className="text-[10px] uppercase tracking-wide text-muted-foreground">Premix at {activeSite?.name ?? "pub"}</p><p className="mt-1 text-lg font-semibold tabular-nums">{formatMl(premixStock)} ml</p></div><div><p className="text-[10px] uppercase tracking-wide text-muted-foreground">{recipe.kind === "shot" ? "Shots ready" : "Cocktails ready"}</p><p className="mt-1 text-lg font-semibold tabular-nums">{formatQuantity(servesAvailable)}</p></div></div>
                  {canViewPrices && <div className="flex items-center justify-between gap-3 rounded-sm border border-border bg-secondary/35 px-3 py-2"><span className="text-xs text-muted-foreground">Estimated ingredient cost per cocktail</span><strong className="shrink-0 text-sm tabular-nums">{money(costPerServe(recipe))}</strong></div>}
                  {recentBatch && <p className="text-xs text-muted-foreground">Last batch: {dateLabel(recentBatch.date)} · {recentBatch.preparedBy} · {formatQuantity(batchCount)} {batchCount === 1 ? "batch" : "batches"} logged here.</p>}
                  {!recentBatch && <p className="text-xs text-muted-foreground">No premix batches recorded at this pub yet.</p>}
                  {canRecord && <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <Button variant="outline" className="gap-2" onClick={() => makeBatch(recipe)} disabled={!activeSiteId}><PackagePlus size={15} /> Make {formatMl(currentYield)} ml batch</Button>
                    <div className="flex min-w-0 flex-wrap gap-2"><Input aria-label={`Number of individual ${recipe.name} cocktails`} type="number" min="1" step="1" value={servingCounts[recipe.id] ?? "1"} onChange={(event) => setServingCounts((current) => ({ ...current, [recipe.id]: event.target.value }))} className="w-20 tabular-nums" /><Button className="gap-2" onClick={() => recordServes(recipe)} disabled={!activeSiteId}><CheckCircle2 size={15} /> {recipe.kind === "shot" ? "Serve shots" : "Serve cocktails"}</Button></div>
                  </div>}
                  {!canRecord && <p className="rounded-sm bg-muted p-3 text-xs text-muted-foreground">This role can view recipes but can’t record batches or serves.</p>}
                </div>
              </article>
            );
          }) : <div className="grid min-h-56 place-items-center rounded-md border border-dashed border-border bg-card px-5 py-8 text-center"><div className="max-w-sm"><span className="mx-auto grid size-10 place-items-center rounded-full bg-secondary text-primary"><Plus size={18} /></span><p className="mt-3 font-heading text-2xl">No saved recipes yet</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Choose the liquid products in your premix and the mixers added to each drink, then save it for the bar team.</p></div></div>}
        </section>
      </div>
      <AlertDialog open={Boolean(recipeToDelete)} onOpenChange={(open) => { if (!open) setRecipeToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {recipeToDelete?.name ?? "this recipe"}?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes the recipe and its batch and serving log. Its generated cocktail mix leaves active products, while past wastage records stay in your reports.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep recipe</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={removeRecipe}>Delete recipe</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
