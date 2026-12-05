import { cocktailsPerMeasure } from "@/lib/cellar-cocktail-portions";
import { cocktailPremixYieldMl, productLabel, recipeIngredientCost, recipeIngredientStockUnits, stockUnitVolumeMl, type CellarState, type CocktailRecipe, type Product } from "@/lib/cellar-data";
import type { WastageRecord } from "@/lib/cellar-operations";

export function validCocktailRecipe(recipe: CocktailRecipe, products: Product[]): boolean {
  const validLines = (lines: CocktailRecipe["premixIngredients"]) => Array.isArray(lines) && lines.every((line) => Number.isFinite(line.quantityMl) && line.quantityMl > 0 && products.some((product) => product.id === line.productId && !product.archived && !product.recipeId && Boolean(stockUnitVolumeMl(product))));
  return Boolean(recipe.name.trim()) && (recipe.kind === undefined || recipe.kind === "cocktail" || recipe.kind === "shot")
    && Number.isFinite(recipe.measureMl) && recipe.measureMl > 0 && Number.isInteger(cocktailsPerMeasure(recipe)) && cocktailsPerMeasure(recipe) >= 1 && cocktailsPerMeasure(recipe) <= 20
    && validLines(recipe.premixIngredients) && recipe.premixIngredients.length > 0 && validLines(recipe.servingIngredients)
    && (recipe.kind === "shot" ? recipe.servingIngredients.length === 0 && cocktailsPerMeasure(recipe) === 1 : recipe.servingIngredients.length > 0);
}

export function recipeWastageSnapshot(recipe: CocktailRecipe, products: Product[], pours: number) {
  if (!Number.isInteger(pours) || pours <= 0 || !validCocktailRecipe(recipe, products)) return null;
  const premixMl = recipe.measureMl * pours;
  const yieldMl = cocktailPremixYieldMl(recipe, products);
  if (!Number.isFinite(premixMl) || yieldMl <= 0) return null;
  const mixers = recipe.servingIngredients.map((line) => {
    const product = products.find((item) => item.id === line.productId)!;
    const quantityMl = line.quantityMl * cocktailsPerMeasure(recipe) * pours;
    return { productId: product.id, name: productLabel(product), quantityMl, stockQuantity: recipeIngredientStockUnits(product, quantityMl), stockUnit: product.unit };
  });
  const batchCost = recipe.premixIngredients.reduce((sum, line) => sum + recipeIngredientCost(products.find((item) => item.id === line.productId)!, line.quantityMl), 0);
  const estimatedCost = batchCost * premixMl / yieldMl + mixers.reduce((sum, line) => sum + recipeIngredientCost(products.find((item) => item.id === line.productId)!, line.quantityMl), 0);
  return { recipeId: recipe.id, premixMl, pours, mixers, estimatedCost };
}

/** Batch creation already consumed the raw premix ingredients; do not charge them twice. */
export function applyRecipeWastage(data: CellarState, records: WastageRecord[]): { data: CellarState; records: WastageRecord[] } | { error: string } {
  let next = data;
  const normalised: WastageRecord[] = [];
  for (const record of records) {
    const product = next.products.find((item) => item.id === record.productId && !item.archived);
    if (!product?.recipeId) { normalised.push(record); continue; }
    const recipe = next.cocktailRecipes.find((item) => item.id === product.recipeId);
    const snapshot = recipe ? recipeWastageSnapshot(recipe, next.products, record.quantity) : null;
    if (!recipe || !snapshot || record.unit !== "pour") return { error: "Choose a configured recipe and a positive whole number of full pours / deals." };
    if (!next.sites.some((site) => site.id === record.siteId)) return { error: "Choose a valid pub." };
    if ((recipe.premixStockMlBySite[record.siteId] ?? 0) + 1e-9 < snapshot.premixMl) return { error: `Not enough prepared ${recipe.name} at this pub. Record the premix batch first.` };
    const deductions = new Map<string, number>();
    for (const mixer of snapshot.mixers) deductions.set(mixer.productId, (deductions.get(mixer.productId) ?? 0) + mixer.stockQuantity);
    for (const [id, quantity] of deductions) {
      if (!Number.isFinite(quantity) || quantity <= 0 || (next.products.find((item) => item.id === id)?.stock[record.siteId] ?? 0) + 1e-9 < quantity) return { error: "Not enough mixer stock at this pub. Check the recipe and stock balances." };
    }
    next = { ...next,
      products: next.products.map((item) => deductions.has(item.id) ? { ...item, stock: { ...item.stock, [record.siteId]: Number(Math.max(0, (item.stock[record.siteId] ?? 0) - deductions.get(item.id)!).toFixed(10)) } } : item),
      cocktailRecipes: next.cocktailRecipes.map((item) => item.id === recipe.id ? { ...item, premixStockMlBySite: { ...item.premixStockMlBySite, [record.siteId]: Number(Math.max(0, (item.premixStockMlBySite[record.siteId] ?? 0) - snapshot.premixMl).toFixed(10)) } } : item),
    };
    const saved = { ...record, recipeWastage: snapshot };
    const description = recipeWastageDescription(saved);
    normalised.push({ ...saved, notes: record.notes.endsWith(description) ? record.notes : [record.notes, description].filter(Boolean).join(" · ") });
  }
  return { data: next, records: normalised };
}

export function recipeWastageDescription(record: WastageRecord): string {
  const detail = record.recipeWastage;
  if (!detail) return "";
  return `${detail.premixMl} ml premix${detail.mixers.length ? ` + ${detail.mixers.map((line) => `${line.quantityMl} ml ${line.name}`).join(" + ")}` : " · no mixer"}`;
}
