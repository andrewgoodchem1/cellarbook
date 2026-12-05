import { cocktailPremixYieldMl, recipeIngredientCost, type CocktailRecipe, type Product } from "@/lib/cellar-data";

/** Existing 100ml pours are the two-cocktail deal; explicit settings override it. */
export function cocktailsPerMeasure(recipe: Pick<CocktailRecipe, "measureMl" | "cocktailsPerMeasure">): number {
  return recipe.cocktailsPerMeasure ?? (recipe.measureMl === 100 ? 2 : 1);
}

export function premixMlPerCocktail(recipe: Pick<CocktailRecipe, "measureMl" | "cocktailsPerMeasure">): number {
  return recipe.measureMl / cocktailsPerMeasure(recipe);
}

export function cocktailIngredientCost(recipe: CocktailRecipe, products: Product[]): number {
  const cost = (lines: CocktailRecipe["premixIngredients"]) => lines.reduce((sum, line) => {
    const product = products.find((item) => item.id === line.productId);
    return sum + (product ? recipeIngredientCost(product, line.quantityMl) : 0);
  }, 0);
  const yieldMl = cocktailPremixYieldMl(recipe, products);
  return (yieldMl > 0 ? cost(recipe.premixIngredients) / yieldMl * premixMlPerCocktail(recipe) : 0)
    + cost(recipe.servingIngredients); // mixers are already entered per individual cocktail
}
