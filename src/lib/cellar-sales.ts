import type { CellarDocument, Product, Site, WeeklyProductSale } from "@/lib/cellar-data";

export const salesWeeks = [
  "2026-09-21",
  "2026-09-28",
  "2026-10-05",
  "2026-10-12",
  "2026-10-19",
  "2026-10-26",
  "2026-11-02",
  "2026-11-09",
];

export const productYields: Record<string, number> = {
  moretti: 52,
  guinness: 88,
  landlord: 72,
  aspall: 52,
  coke: 24,
  tonic: 24,
  smirnoff: 84,
  hendricks: 14,
  rioja: 27,
  "white-wine": 4,
  crisps: 48,
  milk: 12,
  chips: 80,
  napkins: 1000,
};

const portionsPerProduct: Record<string, number> = {
  moretti: 440,
  guinness: 300,
  landlord: 245,
  aspall: 135,
  coke: 150,
  tonic: 105,
  smirnoff: 145,
  hendricks: 92,
  rioja: 76,
  "white-wine": 108,
  crisps: 175,
  milk: 72,
  chips: 235,
  napkins: 460,
};

const sellingPrices: Record<string, number> = {
  moretti: 6.25,
  guinness: 5.3,
  landlord: 5.1,
  aspall: 5.5,
  coke: 2.6,
  tonic: 2.8,
  smirnoff: 3.9,
  hendricks: 7.8,
  rioja: 5.8,
  "white-wine": 5.4,
  crisps: 1.9,
  milk: 2.8,
  chips: 5.5,
  napkins: 0.05,
};

const weeklyFactors = [1, 1.04, 0.97, 0.84, 1.08, 1.02, 0.94, 1.05];
const weeklyCategoryFactors: Record<number, Partial<Record<Product["category"], number>>> = {
  6: { Food: 2.1 },
};

const siteCategoryFactors: Record<string, Record<string, number>> = {
  leeds: { Draught: 1.1, Spirits: 1.5, Wine: 1.25, "Soft Drinks": 0.8, Food: 0.65, Consumables: 0.8 },
  york: { Draught: 1.5, Spirits: 0.65, Wine: 0.7, "Soft Drinks": 1.2, Food: 0.95, Consumables: 1 },
  harrogate: { Draught: 0.75, Spirits: 0.8, Wine: 1.1, "Soft Drinks": 1.5, Food: 1.5, Consumables: 1.2 },
};

function round(value: number, places = 4) {
  const scale = 10 ** places;
  return Math.round((value + Number.EPSILON) * scale) / scale;
}

function weekForDate(date: string) {
  return salesWeeks.find((week, index) => {
    const next = salesWeeks[index + 1];
    return date >= week && (!next || date < next);
  }) ?? salesWeeks[0];
}

function specialVarianceRate(siteId: string, productId: string) {
  if (siteId === "york" && productId === "smirnoff") return 0.052;
  if (siteId === "york" && productId === "hendricks") return 0.048;
  if (siteId === "harrogate" && productId === "moretti") return 0.058;
  if (siteId === "harrogate" && productId === "guinness") return 0.046;
  if (siteId === "york" && productId === "moretti") return 0.031;
  if (siteId === "harrogate" && productId === "aspall") return 0.028;
  return 0.006;
}

function approvedCredits(documents: CellarDocument[]) {
  const credits = new Map<string, number>();
  for (const document of documents) {
    if (document.status !== "Approved" || document.type !== "Credit note") continue;
    const keyWeek = weekForDate(document.date);
    for (const line of document.lines) {
      if (!line.productId) continue;
      const key = `${keyWeek}:${document.siteId}:${line.productId}`;
      credits.set(key, (credits.get(key) ?? 0) - Math.abs(line.quantity));
    }
  }
  return credits;
}

export function seedWeeklyProductSales(products: Product[], sites: Site[], documents: CellarDocument[]): WeeklyProductSale[] {
  const creditMovements = approvedCredits(documents);
  const records: WeeklyProductSale[] = [];

  for (const site of sites) {
    for (const product of products) {
      const yieldPerUnit = productYields[product.id];
      if (!yieldPerUnit) continue;
      const basePortions = portionsPerProduct[product.id] ?? 24;
      const sellingPrice = sellingPrices[product.id] ?? 3;
      const categoryFactor = siteCategoryFactors[site.id]?.[product.category] ?? 1;
      const varianceRate = specialVarianceRate(site.id, product.id);
      const startStock = product.opening[site.id] ?? 0;
      const targetClosingStock = product.stock[site.id] ?? 0;
      let previousClosing = startStock;

      salesWeeks.forEach((weekStart, weekIndex) => {
        const weekCategoryFactor = weeklyCategoryFactors[weekIndex]?.[product.category] ?? 1;
        const unitsSold = Math.max(0, Math.round(basePortions * categoryFactor * weeklyFactors[weekIndex] * weekCategoryFactor));
        const netSales = round(unitsSold * sellingPrice, 2);
        const theoreticalUsage = unitsSold / yieldPerUnit;
        const varianceUnits = netSales > 0 ? (netSales * varianceRate) / product.cost : 0;
        const actualUsage = theoreticalUsage + varianceUnits;
        const catalogueCost = product.id === "moretti" && weekIndex < 5 ? round(product.cost / 1.068, 2) : product.cost;
        const closingStock = round(startStock + ((targetClosingStock - startStock) * (weekIndex + 1)) / salesWeeks.length);
        const creditsOut = round(creditMovements.get(`${weekStart}:${site.id}:${product.id}`) ?? 0);
        const transfers = 0;
        const deliveriesIn = Math.max(0, round(closingStock - previousClosing - creditsOut + actualUsage));

        records.push({
          weekStart,
          siteId: site.id,
          productId: product.id,
          unitsSold,
          netSales,
          catalogueCost,
          openingStock: round(previousClosing),
          deliveriesIn,
          creditsOut,
          transfers,
          closingStock,
          salesSource: "demo",
        });
        previousClosing = closingStock;
      });
    }
  }

  return records;
}
