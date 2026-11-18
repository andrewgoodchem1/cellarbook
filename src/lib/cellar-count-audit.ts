import { countLocationApplies } from "@/lib/cellar-count-locations";
import { countAreas, areaChecked } from "@/lib/cellar-count-progress";
import { productLabel, type Product, type StockCount, type StockCountAudit } from "@/lib/cellar-data";

/** Server supplies actor/time. Client-supplied history is never trusted. One event per saved change. */
export function auditCountChange(previous: StockCount | undefined, count: StockCount, products: Product[], actorId: string, actorName: string, at: string): StockCountAudit | null {
  const changes: StockCountAudit["changes"] = [];
  const beforeAreas = previous ? countAreas(previous) : [];
  for (const area of countAreas(count)) {
    const beforeArea = beforeAreas.find((entry) => entry.id === area.id);
    for (const id of Object.keys(count.quantities)) {
      if (!countLocationApplies(count, id, area.id)) continue;
      const before = beforeArea ? beforeArea.quantities[id] ?? 0 : null;
      const after = area.quantities[id] ?? 0;
      const checkedBefore = previous ? areaChecked(previous, id, area.id) : false;
      const checkedAfter = areaChecked(count, id, area.id);
      if ((previous && before !== after) || checkedBefore !== checkedAfter) {
        const product = products.find((entry) => entry.id === id);
        changes.push({ productId: id, product: product ? `${productLabel(product)} · ${product.pack}` : id, unit: product?.unit ?? "stock units", area: area.name, before, after, checkedBefore, checkedAfter });
      }
    }
  }
  const notes: string[] = [];
  const itemIds = new Set([...(previous?.unlistedItems ?? []).map((item) => item.id), ...(count.unlistedItems ?? []).map((item) => item.id)]);
  for (const id of itemIds) {
    const before = previous?.unlistedItems?.find((item) => item.id === id);
    const after = count.unlistedItems?.find((item) => item.id === id);
    if (before?.productId && after?.productId) continue;
    const label = `${after?.name ?? before?.name} · ${after?.pack ?? before?.pack}`;
    if (!before) notes.push(`Unlisted item added: ${label}`);
    if (!after) notes.push(`Unlisted item removed: ${label}`);
    if (after?.productId && !before?.productId) notes.push(`Unlisted item registered in catalogue: ${label}`);
    for (const areaId of new Set([...Object.keys(before?.quantities ?? {}), ...Object.keys(after?.quantities ?? {})])) {
      const oldValue = before?.quantities[areaId], newValue = after?.quantities[areaId];
      if (oldValue === newValue) continue;
      const areaName = countAreas(count).find((area) => area.id === areaId)?.name ?? areaId;
      notes.push(`Unlisted ${label} · ${areaName}: ${oldValue ?? "Not recorded"} → ${newValue ?? "Removed"} ${after?.unit ?? before?.unit}`);
    }
  }
  const removed = (count.excludedProductIds ?? []).filter((id) => !previous?.excludedProductIds?.includes(id));
  const restored = (previous?.excludedProductIds ?? []).filter((id) => !count.excludedProductIds?.includes(id));
  const action = !previous ? "Started" : previous.status !== count.status ? "Completed" : "Updated";
  const areasChanged = JSON.stringify(previous?.locations?.map(({ id, name }) => [id, name]) ?? []) !== JSON.stringify(count.locations?.map(({ id, name }) => [id, name]) ?? []);
  if (action === "Updated" && !changes.length && !removed.length && !restored.length && !areasChanged && !notes.length) return null;
  return { id: crypto.randomUUID(), actorId, actorName, at, action, changes, removed, restored, areasChanged, notes };
}
