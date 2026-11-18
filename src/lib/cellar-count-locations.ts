import type { StockCount, StockCountLocation } from "@/lib/cellar-data";

export const MAX_COUNT_LOCATIONS = 20;

export function freshCountLocations(previous?: StockCount): StockCountLocation[] {
  const names = previous?.locations?.map(({ name }) => name) ?? ["Cellar", "Bar"];
  return names.map((name, index) => ({ id: `area-${index}`, name, quantities: {} }));
}

export function sumCountLocations(count: StockCount): Record<string, number> {
  if (!count.locations) return count.quantities;
  return Object.fromEntries(Object.keys(count.quantities).map((id) => [id,
    count.locations!.reduce((total, location) => total + (location.quantities[id] ?? 0), 0),
  ]));
}

/** An old sheet's existing total is retained once, never copied into each area. */
export function addCountLocation(count: StockCount, name: string, id: string): StockCount | null {
  const trimmed = name.trim();
  const locations = count.locations ?? [{ id: "previous", name: "Previously counted", quantities: { ...count.quantities } }];
  if (count.status !== "In progress" || !trimmed || trimmed.length > 60 || locations.length >= MAX_COUNT_LOCATIONS
    || locations.some((area) => area.id === id || area.name.toLowerCase() === trimmed.toLowerCase())) return null;
  return { ...count, locations: [...locations, { id, name: trimmed, quantities: {} }],
    ...(count.locations ? {} : { unlistedItems: count.unlistedItems?.map((item) => item.productId ? item : ({ ...item, quantities: { previous: item.quantities.total ?? 0 } })) }),
  };
}

export function setCountLocationQuantity(count: StockCount, locationId: string, productId: string, quantity: number): StockCount {
  if (!countLocationApplies(count, productId, locationId) || count.status !== "In progress" || !Object.hasOwn(count.quantities, productId) || !Number.isFinite(quantity) || quantity < 0) return count;
  if (!count.locations) return { ...count, quantities: { ...count.quantities, [productId]: quantity } };
  if (!count.locations.some(({ id }) => id === locationId)) return count;
  const next = { ...count, locations: count.locations.map((area) => area.id === locationId
    ? { ...area, quantities: { ...area.quantities, [productId]: quantity } } : area) };
  return { ...next, quantities: sumCountLocations(next) };
}

/** Validate the breakdown as well as its canonical totals at the server boundary. */
export function validCountLocations(count: StockCount, previous?: StockCount): boolean {
  if (!count.locations) return !previous?.locations;
  if (!Array.isArray(count.locations) || !count.locations.length || count.locations.length > MAX_COUNT_LOCATIONS) return false;
  const ids = new Set<string>(), names = new Set<string>();
  for (const area of count.locations) {
    if (!area || typeof area.id !== "string" || !area.id || ids.has(area.id)
      || typeof area.name !== "string" || !area.name.trim() || area.name.length > 60 || names.has(area.name.trim().toLowerCase())
      || !area.quantities || typeof area.quantities !== "object" || Array.isArray(area.quantities)) return false;
    ids.add(area.id); names.add(area.name.trim().toLowerCase());
    if (Object.entries(area.quantities).some(([id, qty]) => !countLocationApplies(count, id, area.id) || !Object.hasOwn(count.quantities, id) || !Number.isFinite(qty) || qty < 0)) return false;
  }
  const summed = sumCountLocations(count);
  return Object.entries(count.quantities).every(([id, qty]) => Number.isFinite(qty) && qty >= 0 && Math.abs(summed[id] - qty) < 1e-9);
}


export function countLocationApplies(count: StockCount, productId: string, areaId: string): boolean {
  return !count.cellarOnlyProductIds?.includes(productId) || areaId === count.cellarAreaId;
}

/** Keep old sheets unchanged; freeze new draught location rules against client tampering. */
export function validCountLocationRules(count: StockCount, previous: StockCount | undefined, products: Array<{ id: string; category: string }>): boolean {
  if (previous) {
    if (previous.cellarOnlyProductIds === undefined) return count.cellarOnlyProductIds === undefined && count.cellarAreaId === undefined;
    const newlyResolved = (count.unlistedItems ?? []).filter((item) => item.productId && !previous.unlistedItems?.find((before) => before.id === item.id)?.productId && item.category === "Draught").map((item) => item.productId!);
    return Array.isArray(count.cellarOnlyProductIds) && JSON.stringify(count.cellarOnlyProductIds) === JSON.stringify([...previous.cellarOnlyProductIds, ...newlyResolved])
      && count.cellarAreaId === previous.cellarAreaId && Boolean(count.locations?.some((area) => area.id === count.cellarAreaId && area.name.trim().toLowerCase() === "cellar"));
  }
  if (count.cellarOnlyProductIds === undefined) return count.cellarAreaId === undefined;
  const expected = products.filter((product) => product.category === "Draught" && Object.hasOwn(count.quantities, product.id)).map((product) => product.id).sort();
  return Array.isArray(count.cellarOnlyProductIds) && new Set(count.cellarOnlyProductIds).size === count.cellarOnlyProductIds.length
    && JSON.stringify([...count.cellarOnlyProductIds].sort()) === JSON.stringify(expected)
    && Boolean(count.locations?.some((area) => area.id === count.cellarAreaId && area.name.trim().toLowerCase() === "cellar"));
}
