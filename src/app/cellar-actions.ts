"use server";

import { productsForWastageEntry } from "@/lib/cellar-wastage-products";
import { spiritTypes } from "@/lib/cellar-spirit-types";
import { applyCellarRetention } from "@/lib/cellar-retention";
import { applyRecipeWastage, validCocktailRecipe } from "@/lib/cellar-recipe-wastage";
import { canCompleteReviewedCount, validCountProgress } from "@/lib/cellar-count-progress";
import { auditCountChange } from "@/lib/cellar-count-audit";
import { validCountExclusions, validProductIdList } from "@/lib/cellar-count-range";
import { globalAdminCandidates, hasGlobalAdminAccess } from "@/lib/cellar-global-access";
import { canManageCustomerOrganisations } from "@/lib/cellar-owner";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { cellarGlobalAdminGrant, cellarGroup, cellarInvite, cellarJoinRequest, cellarMembership, cellarWorkspace, user } from "@/db/schema";
import {
  can,
  normaliseRolePermissionOverrides,
  roles,
  type CellarState,
  type DocumentType,
  type Role,
  type TeamMember,
} from "@/lib/cellar-data";
import { requireUser } from "@/lib/auth";
import { createUploadUrl } from "@/lib/storage";
import { sendEmailOrThrow } from "@/lib/email";
import { canManageProducts, canUseProductSupplier, productDetails } from "@/lib/cellar-product-access";
import { validIndividualTransfer } from "@/lib/cellar-transfer-units";
import { validUnlistedItems } from "@/lib/cellar-unlisted-count";
import { validCountLocationRules, validCountLocations } from "@/lib/cellar-count-locations";
import { productsForSiteCount } from "@/lib/cellar-count-products";
import { productsForPubDraught, validPubDraughtSetup } from "@/lib/cellar-draught-setup";
import { siteUrl } from "@/lib/site";
import {
  cleanupCellarRetention,
  emptyCellarPayload,
  getCellarMembership,
  getCellarMemberships,
  setActiveCellarOrganisation,
  hasPendingCellarJoinRequest,
  hasOpenCellarInvitation,
  getGroupRoster,
  normaliseCellarPayload,
  readCellarSnapshot,
  type CellarPayload,
} from "@/lib/cellar-workspace";

const allowedUploadTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

function fail(message: string): never {
  throw new Error(message);
}

function jsonSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
function sameDocumentReview(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : value;
  return same(canonical(left), canonical(right));
}

// JSONB may reorder object keys; readonly checks compare values, not serialization order.
function sameCountContent(left: unknown, right: unknown): boolean {
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([key, entry]) => key !== "audit" && entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : value;
  return same(canonical(left), canonical(right));
}

function mergeScoped<T>(current: T[], next: T[], isScoped: (value: T) => boolean): T[] {
  return [...current.filter((value) => !isScoped(value)), ...next.filter(isScoped)];
}

function canUpload(role: Role, type: DocumentType, overrides: ReturnType<typeof normaliseRolePermissionOverrides>): boolean {
  return can(role, "upload-any", overrides) || (type === "Delivery note" && can(role, "upload-delivery", overrides));
}

function restoreHiddenDocumentPrices(current: CellarState, next: CellarState): CellarState["documents"] {
  const prior = new Map(current.documents.map((document) => [document.id, document]));
  return next.documents.map((document) => {
    const saved = prior.get(document.id);
    if (!saved) return document;
    const savedLines = new Map(saved.lines.map((line) => [line.id, line]));
    const lines = document.lines.map((line) => {
      const priorLine = savedLines.get(line.id);
      return priorLine ? { ...line, unitCost: priorLine.unitCost, lineTotal: priorLine.lineTotal } : line;
    });
    return { ...document, sourcePhotoId: saved.sourcePhotoId, lines, subtotal: saved.subtotal, vat: saved.vat, total: saved.total };
  });
}

function mergeProductSiteValues(current: CellarState["products"], next: CellarState["products"], siteIds: Set<string>, allowBaselineUpdates: boolean, allowParUpdates: boolean) {
  const nextById = new Map(next.map((product) => [product.id, product]));
  return current.map((product) => {
    const updated = nextById.get(product.id);
    if (!updated) return product;
    return {
      ...product,
      stock: { ...product.stock, ...Object.fromEntries(Object.entries(updated.stock).filter(([id]) => siteIds.has(id))) },
      opening: allowBaselineUpdates ? { ...product.opening, ...Object.fromEntries(Object.entries(updated.opening).filter(([id]) => siteIds.has(id))) } : product.opening,
      parBySite: allowParUpdates ? { ...Object.fromEntries(Object.entries(product.parBySite ?? {}).filter(([id]) => !siteIds.has(id))), ...Object.fromEntries(Object.entries(updated.parBySite ?? {}).filter(([id]) => siteIds.has(id))) } : product.parBySite,
    };
  });
}

function mergeScopedRecipes(current: CellarState["cocktailRecipes"], next: CellarState["cocktailRecipes"], siteIds: Set<string>) {
  const nextById = new Map(next.map((recipe) => [recipe.id, recipe]));
  return current.map((recipe) => {
    const updated = nextById.get(recipe.id);
    if (!updated) return recipe;
    const priorBatches = new Map(recipe.batches.map((record) => [record.id, record]));
    const priorServes = new Map(recipe.serves.map((record) => [record.id, record]));
    return {
      ...recipe,
      premixStockMlBySite: { ...recipe.premixStockMlBySite, ...Object.fromEntries(Object.entries(updated.premixStockMlBySite).filter(([id]) => siteIds.has(id))) },
      batches: mergeScoped(recipe.batches, updated.batches, (record) => siteIds.has(record.siteId)).map((record) => priorBatches.get(record.id) ?? record),
      serves: mergeScoped(recipe.serves, updated.serves, (record) => siteIds.has(record.siteId)).map((record) => priorServes.get(record.id) ?? record),
    };
  });
}

function scopedRecipeActivity(recipes: CellarState["cocktailRecipes"], siteIds: Set<string>) {
  return recipes.map((recipe) => ({
    id: recipe.id,
    stock: Object.fromEntries(Object.entries(recipe.premixStockMlBySite).filter(([id]) => siteIds.has(id))),
    batches: recipe.batches.filter((record) => siteIds.has(record.siteId)),
    serves: recipe.serves.filter((record) => siteIds.has(record.siteId)),
  }));
}

async function assertWorkspaceChanges(
  member: NonNullable<Awaited<ReturnType<typeof getCellarMembership>>>,
  stored: CellarPayload,
  incoming: CellarPayload,
  actor: { id: string; name: string },
): Promise<CellarPayload> {
  const overrides = normaliseRolePermissionOverrides(stored.rolePermissionOverrides);
  const allowedSiteIds = member.role === "Group Admin"
    ? new Set(stored.data.sites.map((site) => site.id).concat(incoming.data.sites.map((site) => site.id)))
    : new Set(member.siteIds);
  const inScope = (siteId: string) => allowedSiteIds.has(siteId);
  const admin = member.role === "Group Admin";
  const nextData: CellarState = { ...stored.data };
  for (const product of incoming.data.products) {
    if (product.spiritType !== undefined && (product.category !== "Spirits" || !spiritTypes.includes(product.spiritType))) fail("Choose a valid spirit type for a Spirits product.");
  }

  if (admin) {
    nextData.sites = incoming.data.sites;
  } else if (!same(stored.data.sites.filter((site) => inScope(site.id)), incoming.data.sites)) {
    const incomingById = new Map(incoming.data.sites.map((site) => [site.id, site]));
    const scopedSites = stored.data.sites.filter((site) => inScope(site.id));
    if (incoming.data.sites.length !== scopedSites.length || scopedSites.some((site) => !incomingById.has(site.id))) fail("Only the Group Admin can add or remove pubs.");
    nextData.sites = stored.data.sites.map((site) => {
      const updated = incomingById.get(site.id);
      if (!updated || !inScope(site.id)) return site;
      if (!same({ ...site, draughtLines: undefined, stockCountExcludedProductIds: undefined }, { ...updated, draughtLines: undefined, stockCountExcludedProductIds: undefined })) fail("Only the Group Admin can change pub details.");
      if (!same(site.draughtLines, updated.draughtLines) && !can(member.role, "edit", overrides)) fail("Your role can’t change pub setup.");
      if (!same(site.stockCountExcludedProductIds, updated.stockCountExcludedProductIds) && !can(member.role, "stock-take", overrides)) fail("Your role can’t change the stocktake product range.");
      return { ...site, draughtLines: updated.draughtLines, stockCountExcludedProductIds: updated.stockCountExcludedProductIds ?? site.stockCountExcludedProductIds };
    });
  }
  for (const site of nextData.sites) {
    if (!validProductIdList(site.stockCountExcludedProductIds)) fail("Choose unique product IDs for the stocktake range.");
    const previous = stored.data.sites.find((item) => item.id === site.id);
    // An older client must not erase the saved range by omitting the new field.
    if (previous?.stockCountExcludedProductIds && site.stockCountExcludedProductIds === undefined) site.stockCountExcludedProductIds = previous.stockCountExcludedProductIds;
    if ((site.stockCountExcludedProductIds ?? []).some((id) => !previous?.stockCountExcludedProductIds?.includes(id) && !stored.data.products.some((product) => product.id === id) && !incoming.data.products.some((product) => product.id === id))) fail("Choose an existing product for the stocktake range.");
  }

  for (const previous of stored.data.products) {
    const updated = incoming.data.products.find((product) => product.id === previous.id);
    if (!updated) continue;
    for (const id of allowedSiteIds) {
      if (previous.parBySite?.[id] === updated.parBySite?.[id]) continue;
      if (!admin && member.role !== "Site Manager" && !can(member.role, "stock-take", overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t change pub par levels.");
      if (updated.parBySite?.[id] !== undefined && (!Number.isFinite(updated.parBySite[id]) || updated.parBySite[id] < 0)) fail("Par levels must be finite non-negative numbers.");
      if (member.role === "Site Manager" && (!stored.data.suppliers.some((supplier) => supplier.id === previous.supplierId && !supplier.archived && supplier.sites.includes(id)) || previous.recipeId || previous.archived)) fail("Set pars only for active products supplied to your assigned pub.");
    }
  }
  if (admin) {
    nextData.products = incoming.data.products;
    // Older clients omitted unassigned suppliers from admin snapshots. Retain any
    // still-referenced supplier rather than silently orphaning catalogue products.
    const incomingSupplierIds = new Set(incoming.data.suppliers.map((supplier) => supplier.id));
    const referencedSupplierIds = new Set(incoming.data.products.map((product) => product.supplierId));
    nextData.suppliers = [...incoming.data.suppliers, ...stored.data.suppliers.filter((supplier) =>
      !incomingSupplierIds.has(supplier.id) && referencedSupplierIds.has(supplier.id))];
    nextData.cocktailRecipes = incoming.data.cocktailRecipes;
  } else {
    const productStockChanged = stored.data.products.some((product) => {
      const next = incoming.data.products.find((item) => item.id === product.id);
      if (!next) return false;
      const keys = [...allowedSiteIds];
      return keys.some((id) => product.stock[id] !== next.stock[id] || product.opening[id] !== next.opening[id]);
    });
    const productBaselineChanged = stored.data.products.some((product) => {
      const next = incoming.data.products.find((item) => item.id === product.id);
      return Boolean(next && [...allowedSiteIds].some((id) => product.opening[id] !== next.opening[id]));
    });
    if (productBaselineChanged && !can(member.role, "stock-take", overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t change opening stock or par levels.");
    if (productStockChanged && !can(member.role, "stock-take", overrides) && !can(member.role, "approve", overrides) && !can(member.role, "record-wastage", overrides) && !can(member.role, "record-recipes", overrides) && !can(member.role, "transfer-stock", overrides)) fail("Your role can’t update stock records.");
    nextData.products = mergeProductSiteValues(stored.data.products, incoming.data.products, allowedSiteIds, can(member.role, "stock-take", overrides) || can(member.role, "approve", overrides), member.role === "Site Manager" || can(member.role, "stock-take", overrides) || can(member.role, "approve", overrides));
    const savedProducts = new Map(stored.data.products.map((product) => [product.id, product]));
    const incomingProducts = new Map(incoming.data.products.map((product) => [product.id, product]));
    if (incomingProducts.size !== incoming.data.products.length) fail("Product IDs must be unique.");
    const managesProducts = canManageProducts(member.role, overrides);
    const accessible = (supplierId: string) => canUseProductSupplier(stored.data.suppliers, supplierId, [...allowedSiteIds]);
    for (const product of stored.data.products) {
      if (accessible(product.supplierId) && !incomingProducts.has(product.id)) fail("Product removal is restricted to Group Admins.");
    }
    nextData.products = nextData.products.map((product) => {
      const previous = savedProducts.get(product.id)!;
      const updated = incomingProducts.get(product.id);
      if (!updated || same(productDetails(previous), productDetails(updated))) return product;
      if (!managesProducts || previous.recipeId || updated.recipeId || !accessible(previous.supplierId) || !accessible(updated.supplierId)) fail("Enable Manage products and View supplier prices; only suppliers serving assigned pubs are eligible.");
      if (Boolean(previous.archived) !== Boolean(updated.archived)) fail("Only Group Admins can retire or restore products.");
      return { ...updated, stock: product.stock, opening: product.opening, parBySite: { ...product.parBySite, ...Object.fromEntries(Object.entries(updated.parBySite ?? {}).filter(([id]) => inScope(id))) } };
    });
    for (const product of incoming.data.products.filter((item) => !savedProducts.has(item.id))) {
      if (!managesProducts || product.recipeId || product.archived || !accessible(product.supplierId)) fail("Enable Manage products and View supplier prices, and choose a supplier serving assigned pubs.");
      if (Object.values(product.stock).some((value) => value !== 0) || Object.values(product.opening).some((value) => value !== 0)) fail("New products must start with zero stock; count opening balances separately.");
      const scoped = (values: Record<string, number> | undefined) => Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => inScope(id)));
      nextData.products.push({ ...product, stock: scoped(product.stock), opening: scoped(product.opening), parBySite: scoped(product.parBySite) });
    }
    if (!same(stored.data.suppliers, incoming.data.suppliers)) fail("Only the Group Admin can update supplier details.");
    const recipesChanged = !same(scopedRecipeActivity(stored.data.cocktailRecipes, allowedSiteIds), scopedRecipeActivity(incoming.data.cocktailRecipes, allowedSiteIds));
    if (recipesChanged && !can(member.role, "record-wastage", overrides) && !can(member.role, "record-recipes", overrides)) fail("Your role can’t update cocktail records.");
    const savedRecipeIds = new Set(stored.data.cocktailRecipes.map((recipe) => recipe.id));
    if (incoming.data.cocktailRecipes.some((recipe) => !savedRecipeIds.has(recipe.id))) fail("Only the Group Admin can add cocktail recipes.");
    nextData.cocktailRecipes = mergeScopedRecipes(stored.data.cocktailRecipes, incoming.data.cocktailRecipes, allowedSiteIds);
  }

  for (const site of nextData.sites) {
    const previous = stored.data.sites.find((item) => item.id === site.id);
    if (same(previous?.draughtLines ?? [], site.draughtLines ?? [])) continue;
    const eligibleIds = new Set(productsForPubDraught(nextData.products, nextData.suppliers, site.id).map((product) => product.id));
    if (!validPubDraughtSetup(site.draughtLines ?? [], previous?.draughtLines ?? [], eligibleIds)) {
      fail("Draught setup can only select active draught products from suppliers assigned to this pub. Review supplier assignments before adding a line.");
    }
  }

  const currentDocs = stored.data.documents.filter((document) => inScope(document.siteId));
  const nextDocs = incoming.data.documents.filter((document) => inScope(document.siteId));
  if (!same(currentDocs, nextDocs)) {
    const currentById = new Map(currentDocs.map((document) => [document.id, document]));
    const nextById = new Map(nextDocs.map((document) => [document.id, document]));
    for (const document of nextDocs) {
      const previous = currentById.get(document.id);
      if (!previous) {
        if (!canUpload(member.role, document.type, overrides)) fail("Your role can’t add this paperwork.");
      } else if (document.status === "Approved" && previous.status !== "Approved") {
        if (!can(member.role, "approve", overrides)) fail("Your role can’t approve paperwork.");
      } else if (!same({ ...document, comments: previous.comments }, previous)) {
        if (!canUpload(member.role, document.type, overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t edit this paperwork.");
      } else if (!same(document, previous) && !canUpload(member.role, document.type, overrides) && !can(member.role, "approve", overrides)) {
        fail("Your role can’t edit this paperwork.");
      }
    }
    if (!admin && [...currentById.keys()].some((id) => !nextById.has(id))) fail("Only the Group Admin can remove paperwork.");
    const merged = mergeScoped(stored.data.documents, nextDocs, (document) => inScope(document.siteId));
    nextData.documents = can(member.role, "view-prices", overrides) ? merged : restoreHiddenDocumentPrices(stored.data, { ...stored.data, documents: merged });
  }

  // History is server-owned, including on unchanged saves from old clients.
  incoming.data.counts = incoming.data.counts.map((count) => ({ ...count, audit: stored.data.counts.find((entry) => entry.id === count.id)?.audit }));
  const currentCounts = stored.data.counts.filter((count) => inScope(count.siteId));
  const nextCounts = incoming.data.counts.filter((count) => inScope(count.siteId));
  if (!sameCountContent(currentCounts, nextCounts)) {
    if (!can(member.role, "stock-take", overrides)) fail("Your role can’t record stock takes.");
    const nextCountIds = new Set(nextCounts.map((count) => count.id));
    if (!admin && currentCounts.some((count) => !nextCountIds.has(count.id))) fail("Only Group Admins can delete stocktakes.");
    const previousCounts = new Map(stored.data.counts.map((count) => [count.id, count]));
    for (const count of nextCounts) {
      const previous = previousCounts.get(count.id);
      count.completedAt = previous?.completedAt;
      if (!validCountLocationRules(count, previous, nextData.products)) fail("Invalid cellar-only draught setup. Location rules cannot change on an existing sheet.");
      if (!validCountProgress(count, previous)) fail("Invalid counting progress. Reload older stocktake tabs before saving.");
      if (!validCountExclusions(count, previous)) fail("Invalid removed stocktake products. Completed sheets cannot change their removed lines; reload older tabs.");
      if (previous?.status === "Complete" && !sameCountContent(previous, count)) fail("Completed stocktakes are read only. Start a new count for corrections.");
      if (count.status === "Complete" && previous?.status !== "Complete") {
        for (const id of count.excludedProductIds ?? []) {
          const before = stored.data.products.find((product) => product.id === id);
          const after = nextData.products.find((product) => product.id === id);
          if (before?.stock[count.siteId] !== after?.stock[count.siteId]) fail("Removed stocktake lines must leave ledger balances unchanged.");
        }
      }
      if (!same(previous, count) && !validUnlistedItems(count, previous, admin, nextData.products)) fail("Unlisted products need valid location quantities and Group Admin supplier/price setup before completing the count.");
      if (count.status === "Complete" && previous?.status !== "Complete" && !canCompleteReviewedCount(count)) fail("Check every included item in every location and review the final count before completing.");
      if (count.status === "Complete" && previous?.status !== "Complete") {
        for (const [id, quantity] of Object.entries(count.quantities)) {
          if (count.excludedProductIds?.includes(id)) continue;
          const balance = nextData.products.find((product) => product.id === id)?.stock[count.siteId];
          if (balance === undefined || Math.abs(balance - quantity) > 1e-9) fail("Complete the reviewed count and reconcile its included ledger balances together.");
        }
      }
      for (const item of count.unlistedItems ?? []) {
        if (item.productId && !previous?.unlistedItems?.find((entry) => entry.id === item.id)?.productId) {
          const product = nextData.products.find((entry) => entry.id === item.productId);
          if (!nextData.suppliers.some((supplier) => supplier.id === product?.supplierId && !supplier.archived && supplier.sites.includes(count.siteId))) fail("Choose an active supplier assigned to the counted pub.");
        }
      }
      if (!same(previous, count) && !validCountLocations(count, previous)) fail("Stocktake locations must have unique names, valid quantities and matching pub totals. Reload before saving from an older tab.");
      if (previous) {
        if (previous.siteId !== count.siteId) fail("An existing stocktake cannot be moved to a different pub.");
        // Keep historical lines valid when a supplier is later removed from a pub.
        const original = new Set([...Object.keys(previous.quantities), ...Object.keys(previous.expected)]);
        const resolvedIds = new Set((count.unlistedItems ?? []).filter((item) => item.productId && !previous.unlistedItems?.find((entry) => entry.id === item.id)?.productId).map((item) => item.productId));
        if ([...Object.keys(count.quantities), ...Object.keys(count.expected)].some((id) => !original.has(id) && !resolvedIds.has(id))) fail("Start a new stocktake to change its product list.");
      } else {
        if (!nextData.sites.some((site) => site.id === count.siteId)) fail("Choose a valid pub for this stocktake.");
        const eligible = new Set(productsForSiteCount(nextData.products, nextData.suppliers, count.siteId).map((product) => product.id));
        const notSold = new Set(nextData.sites.find((site) => site.id === count.siteId)?.stockCountExcludedProductIds ?? []);
        // A newly created sheet and its first removal can arrive in one autosave.
        if ([...Object.keys(count.quantities), ...Object.keys(count.expected)].some((id) => !eligible.has(id) || (notSold.has(id) && !count.excludedProductIds?.includes(id)))) fail("New stocktakes can only include products from active suppliers assigned to this pub.");
      }
    }
    nextData.counts = mergeScoped(stored.data.counts, nextCounts.map((count) => {
      const previous = previousCounts.get(count.id);
      count.completedAt = previous?.completedAt;
      const at = new Date().toISOString();
      if (count.status === "Complete" && previous?.status !== "Complete") count.completedAt = at;
      const event = auditCountChange(previous, count, nextData.products, actor.id, actor.name, at);
      return event ? { ...count, audit: [...(previous?.audit ?? []), event] } : count;
    }), (count) => inScope(count.siteId));
  }

  if (new Set(incoming.data.transfers.map((transfer) => transfer.id)).size !== incoming.data.transfers.length) fail("Transfer references must be unique.");
  // Cross-pub transfers are immutable here: only the dedicated locked dispatch /
  // receive actions may change them or post their stock deltas.
  const transferContent = (record: CellarState["transfers"][number]) => {
    const { fromSiteName, toSiteName, ...content } = record;
    void fromSiteName; void toSiteName; return content;
  };
  const crossTransfers = stored.data.transfers.filter((record) => record.fromSiteId !== record.toSiteId && (inScope(record.fromSiteId) || inScope(record.toSiteId)));
  const incomingCross = incoming.data.transfers.filter((record) => record.fromSiteId !== record.toSiteId);
  if (!same(crossTransfers.map(transferContent), incomingCross.map(transferContent))) fail("Inter-site transfers must be dispatched and accepted through the stock-transfer controls. Refresh older tabs before saving.");
  for (const transfer of stored.data.transfers.filter((record) => record.status === "Pending")) {
    if (!nextData.products.some((product) => product.id === transfer.productId) || !nextData.sites.some((site) => site.id === transfer.fromSiteId) || !nextData.sites.some((site) => site.id === transfer.toSiteId)) fail("Resolve pending transfers before removing their product or pub.");
  }
  const internal = (record: CellarState["transfers"][number]) => record.fromSiteId === record.toSiteId && inScope(record.fromSiteId);
  const currentTransfers = stored.data.transfers.filter(internal);
  const nextTransfers = incoming.data.transfers.filter(internal);
  if (!same(currentTransfers.map(transferContent), nextTransfers.map(transferContent))) {
    if (!can(member.role, "transfer-stock", overrides)) fail("Your role can’t transfer stock.");
    for (const transfer of nextTransfers) {
      const previous = currentTransfers.find((record) => record.id === transfer.id);
      if (previous && same(transferContent(previous), transferContent(transfer))) continue;
      const product = nextData.products.find((item) => item.id === transfer.productId);
      if (!Number.isFinite(transfer.quantity) || transfer.quantity <= 0 || !validIndividualTransfer(transfer, product)
        || transfer.status !== undefined || (transfer.itemQuantity !== undefined && !product)) fail("Internal transfers require a valid whole container count and matching case size, without acceptance status.");
    }
  }
  nextData.transfers = [...stored.data.transfers.filter((record) => !internal(record)).map((record) => ({
    ...record,
    fromSiteName: record.fromSiteName ?? stored.data.sites.find((site) => site.id === record.fromSiteId)?.name,
    toSiteName: record.toSiteName ?? stored.data.sites.find((site) => site.id === record.toSiteId)?.name,
  })), ...nextTransfers];

  const currentSales = stored.data.weeklySales.filter((record) => inScope(record.siteId));
  const nextSales = incoming.data.weeklySales.filter((record) => inScope(record.siteId));
  if (!same(currentSales, nextSales)) {
    if (!admin) fail("Only the Group Admin can update sales history.");
    nextData.weeklySales = incoming.data.weeklySales;
  }

  if (!same(stored.data.threshold, incoming.data.threshold)) {
    if (!admin) fail("Only the Group Admin can change stock thresholds.");
    nextData.threshold = incoming.data.threshold;
  }
  if (!same(stored.rolePermissionOverrides, incoming.rolePermissionOverrides) && !admin) fail("Only the Group Admin can change role permissions.");

  const priorWastage = new Map(stored.operations.wastage.map((record) => [record.id, record]));
  // Preserve server-valued snapshots when staff cannot see prices.
  incoming.operations.wastage = incoming.operations.wastage.map((record) => {
    const before = priorWastage.get(record.id);
    return before?.recipeWastage && record.recipeWastage ? { ...record, recipeWastage: { ...record.recipeWastage, estimatedCost: before.recipeWastage.estimatedCost } } : record;
  });
  const newWastage = incoming.operations.wastage.filter((record) => !priorWastage.has(record.id));
  if (new Set(incoming.operations.wastage.map((record) => record.id)).size !== incoming.operations.wastage.length) fail("Wastage IDs must be unique.");
  for (const record of newWastage) {
    if (!inScope(record.siteId) || !productsForWastageEntry(stored.data, record.siteId).some((product) => product.id === record.productId) || !Number.isFinite(record.quantity) || record.quantity <= 0 || !record.date) fail("Record positive wastage at an assigned pub.");
  }
  for (const before of stored.operations.wastage.filter((record) => inScope(record.siteId))) {
    const after = incoming.operations.wastage.find((record) => record.id === before.id);
    if ((before.recipeWastage || member.role === "Bar Staff") && !sameCountContent(before, after)) fail("Saved recipe wastage and bar-staff entries cannot be edited or deleted; record a separate correction with an administrator.");
  }
  const recipeRecords = newWastage.filter((record) => record.recipeWastage || stored.data.products.some((product) => product.id === record.productId && product.recipeId));
  const recipeResult = applyRecipeWastage(stored.data, recipeRecords);
  if ("error" in recipeResult) fail(recipeResult.error);
  for (const record of recipeResult.records) {
    const supplied = newWastage.find((entry) => entry.id === record.id)!;
    if (!record.recipeWastage || !supplied.recipeWastage || !sameCountContent({ ...record.recipeWastage, estimatedCost: 0 }, { ...supplied.recipeWastage, estimatedCost: 0 })) fail("Recipe wastage must include its exact premix and mixer deductions.");
    const snapshot = record.recipeWastage;
    const recipe = nextData.cocktailRecipes.find((entry) => entry.id === snapshot.recipeId);
    const expectedRecipe = recipeResult.data.cocktailRecipes.find((entry) => entry.id === snapshot.recipeId)!;
    if (!recipe || recipe.premixStockMlBySite[record.siteId] !== expectedRecipe.premixStockMlBySite[record.siteId]) fail("Save recipe wastage and its premix stock deduction together.");
    for (const mixer of snapshot.mixers) {
      if (nextData.products.find((product) => product.id === mixer.productId)?.stock[record.siteId] !== recipeResult.data.products.find((product) => product.id === mixer.productId)?.stock[record.siteId]) fail("Save recipe wastage and its mixer deductions together.");
    }
  }
  if (!can(member.role, "record-recipes", overrides) && !sameCountContent(scopedRecipeActivity(nextData.cocktailRecipes, allowedSiteIds), scopedRecipeActivity(recipeResult.data.cocktailRecipes, allowedSiteIds))) fail("Without cocktail batch/serving permission, deduct premix only through recipe wastage.");
  const canChangeStock = (["stock-take", "approve", "transfer-stock", "record-recipes"] as const).some((action) => can(member.role, action, overrides));
  if (member.role === "Bar Staff" && !canChangeStock) {
    for (const product of nextData.products) for (const id of allowedSiteIds) {
      if (product.stock[id] !== recipeResult.data.products.find((entry) => entry.id === product.id)?.stock[id]) fail("Bar Staff can change stock only through configured recipe wastage.");
    }
  }
  incoming.operations.wastage = incoming.operations.wastage.map((record) => recipeResult.records.find((entry) => entry.id === record.id) ?? record);
  for (const recipe of nextData.cocktailRecipes) {
    const previous = stored.data.cocktailRecipes.find((entry) => entry.id === recipe.id);
    if (!previous || !sameCountContent({ ...previous, premixStockMlBySite: undefined, batches: undefined, serves: undefined }, { ...recipe, premixStockMlBySite: undefined, batches: undefined, serves: undefined })) {
      if (!admin || !validCocktailRecipe(recipe, nextData.products)) fail("Only Group Admins can save valid cocktail or premix-only shot recipes.");
    }
  }
  const currentWastage = stored.operations.wastage.filter((record) => inScope(record.siteId));
  const nextWastage = incoming.operations.wastage.filter((record) => inScope(record.siteId));
  const currentCleaning = stored.operations.cleaning.filter((record) => inScope(record.siteId));
  const nextCleaning = incoming.operations.cleaning.filter((record) => inScope(record.siteId));
  if (!same(currentWastage, nextWastage) && !can(member.role, "record-wastage", overrides)) fail("Your role can’t record wastage.");
  if (!same(currentCleaning, nextCleaning) && !can(member.role, "record-cleaning", overrides)) fail("Your role can record wastage, not line cleaning without permission.");

  const currentDrafts = stored.reviewDrafts.filter((draft) => inScope(draft.document.siteId));
  const nextDrafts = incoming.reviewDrafts.filter((draft) => inScope(draft.document.siteId));
  const currentDraftById = new Map(currentDrafts.map((draft) => [draft.id, draft]));
  const nextDraftById = new Map(nextDrafts.map((draft) => [draft.id, draft]));
  if (!sameDocumentReview(currentDrafts, nextDrafts)) {
    for (const draft of nextDrafts) {
      const previous = currentDraftById.get(draft.id);
      if ((!previous || !sameDocumentReview(previous, draft)) && !canUpload(member.role, draft.document.type, overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t update document reviews.");
    }
    if (!admin && [...currentDraftById.keys()].some((id) => !nextDraftById.has(id))) fail("Only the Group Admin can remove document reviews.");
  }
  const mergedDrafts = mergeScoped(stored.reviewDrafts, nextDrafts, (draft) => inScope(draft.document.siteId));

  return {
    data: { ...nextData, users: [] },
    reviewDrafts: mergedDrafts,
    operations: {
      wastage: mergeScoped(stored.operations.wastage, nextWastage.map((record) => priorWastage.has(record.id) ? record : { ...record, recordedBy: actor.name }), (record) => inScope(record.siteId)),
      cleaning: mergeScoped(stored.operations.cleaning, nextCleaning, (record) => inScope(record.siteId)),
    },
    rolePermissionOverrides: admin ? incoming.rolePermissionOverrides : stored.rolePermissionOverrides,
  };
}

/** One-time catalogue seed only; never merges over an existing catalogue. */
export async function copyCellarCatalogue(sourceId: string, destinationId: string) {
  const currentUser = await requireUser();
  if (!sourceId?.trim() || !destinationId?.trim() || sourceId === destinationId) return { error: "Choose two different organisations." };
  return db.transaction(async (tx) => {
    // Stable lock order also protects against two simultaneous reverse copies.
    const grants = await tx.select().from(cellarGlobalAdminGrant)
      .where(and(eq(cellarGlobalAdminGrant.userId, currentUser.id), isNull(cellarGlobalAdminGrant.revokedAt))).for("update");
    const groups = [sourceId, destinationId].sort();
    for (const groupId of groups) {
      const members = await tx.select().from(cellarMembership)
        .where(and(eq(cellarMembership.userId, currentUser.id), eq(cellarMembership.groupId, groupId))).for("update");
      if (!grants.length && !members.some((member) => member.role === "Group Admin")) return { error: "You must be a Group Admin in both organisations." };
    }
    const saved = new Map<string, { payload: Record<string, unknown>; revision: number }>();
    for (const groupId of groups) {
      const [row] = await tx.select().from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).for("update");
      if (!row) return { error: "Open both organisations first so their workspaces are ready." };
      saved.set(groupId, row);
    }
    const source = normaliseCellarPayload(saved.get(sourceId)!.payload);
    const targetRow = saved.get(destinationId)!;
    const target = normaliseCellarPayload(targetRow.payload);
    if (target.data.suppliers.length || target.data.products.length) return { error: "The destination catalogue is not empty. Nothing was copied or overwritten." };
    const supplierIds = new Map(source.data.suppliers.map((supplier) => [supplier.id, randomUUID()]));
    if (!supplierIds.size) return { error: "The source has no suppliers to copy." };
    // Deliberately whitelist catalogue fields. No source accounts, alerts,
    // activity, stock, par levels, recipe links or source pub IDs travel across.
    const suppliers = source.data.suppliers.map((supplier) => ({
      id: supplierIds.get(supplier.id)!, name: supplier.name, archived: supplier.archived,
      categories: [...supplier.categories], accountNumber: "", sites: [], spend: 0, lastDelivery: "—",
    }));
    const eligible = source.data.products.filter((product) => !product.recipeId && supplierIds.has(product.supplierId));
    const products = eligible.map((product) => ({
      id: randomUUID(), name: product.name, flavour: product.flavour, archived: product.archived,
      category: product.category, draughtType: product.draughtType, spiritType: product.spiritType, pack: product.pack, unit: product.unit,
      bottlesPerCase: product.bottlesPerCase, containerMl: product.containerMl, postMixWaterParts: product.postMixWaterParts,
      cost: product.cost, supplierId: supplierIds.get(product.supplierId)!, par: 0, stock: {}, opening: {},
    }));
    const payload = { ...targetRow.payload, data: { ...(targetRow.payload.data as Record<string, unknown>), suppliers, products } };
    if (jsonSize(payload) > 850_000) return { error: "The catalogue is too large to copy in one operation." };
    await tx.update(cellarWorkspace).set({ payload: payload as unknown as Record<string, unknown>, revision: targetRow.revision + 1, updatedAt: new Date() })
      .where(eq(cellarWorkspace.groupId, destinationId));
    return { suppliers: suppliers.length, products: products.length, skipped: source.data.products.length - products.length };
  });
}

export async function createCellarGroup(name: string, importedPayload?: unknown) {
  const currentUser = await requireUser();
  if (await hasPendingCellarJoinRequest(currentUser.id) || await hasOpenCellarInvitation(currentUser.email)) fail("Your invitation is waiting for admin approval. Do not create a new pub group.");
  const memberships = await getCellarMemberships(currentUser.id);
  if (memberships.length && !canManageCustomerOrganisations(currentUser)) fail("Only the configured platform owner can create additional organisations.");
  if (memberships.length && importedPayload !== undefined) fail("New organisations must start empty.");
  const groupName = name.trim();
  if (groupName.length < 2 || groupName.length > 80) fail("Enter a group name between 2 and 80 characters.");
  if (importedPayload !== undefined && jsonSize(importedPayload) > 850_000) fail("The saved records are too large to bring across in one step.");

  const payload = importedPayload === undefined ? emptyCellarPayload() : normaliseCellarPayload(importedPayload);
  const groupId = randomUUID();
  const memberId = randomUUID();
  const rosterMember: TeamMember = {
    id: memberId,
    name: currentUser.name,
    email: currentUser.email,
    role: "Group Admin",
    sites: payload.data.sites.map((site) => site.id),
    lastActive: "Staff account",
    status: "Active",
  };
  payload.data.users = [rosterMember];

  try {
    await db.transaction(async (tx) => {
      await tx.insert(cellarGroup).values({ id: groupId, name: groupName, createdBy: currentUser.id });
      await tx.insert(cellarMembership).values({ id: memberId, groupId, userId: currentUser.id, role: "Group Admin", siteIds: rosterMember.sites });
      await tx.insert(cellarWorkspace).values({ groupId, payload: payload as unknown as Record<string, unknown>, revision: 1 });
    });
  } catch (error) {
    const cause = error instanceof Error && "cause" in error ? error.cause : error;
    if (typeof cause === "object" && cause !== null && "code" in cause && cause.code === "23505" && "constraint" in cause && cause.constraint === "cellar_membership_user_idx") {
      return { error: "The database still allows only one organisation per account. Ask the deployment administrator to apply migration 0001_multiple_organisations.sql, then retry. Your existing organisation is unchanged." };
    }
    throw error;
  }

  await setActiveCellarOrganisation(groupId);
  return { success: true, groupId };
}

export async function switchCellarOrganisation(groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Select an organisation.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("You don’t have access to this organisation.");
  await setActiveCellarOrganisation(member.groupId);
  return { groupId: member.groupId };
}

export async function getCellarSnapshot(groupId: string) {
  const currentUser = await requireUser();
  if (!groupId?.trim()) fail("Select an organisation.");
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Set up your pub group before opening the shared ledger.");
  return readCellarSnapshot(member, currentUser.id);
}

export async function saveCellarSnapshot(payloadValue: unknown, expectedRevision: number, expectedGroupId: string) {
  const currentUser = await requireUser();
  if (!expectedGroupId?.trim()) fail("Select an organisation.");
  const member = await getCellarMembership(currentUser.id, expectedGroupId);
  if (!member) fail("Your staff access is no longer active.");
  if (member.groupId !== expectedGroupId) fail("Your pub group changed. Copy any unsaved edits before reopening this workspace.");
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail("Refresh CellarBook before saving these changes.");
  if (jsonSize(payloadValue) > 850_000) fail("These records are too large to save together.");

  await cleanupCellarRetention(member.groupId);
  let incoming = normaliseCellarPayload(payloadValue);
  const rows = await db.select({ payload: cellarWorkspace.payload, revision: cellarWorkspace.revision })
    .from(cellarWorkspace).where(eq(cellarWorkspace.groupId, member.groupId)).limit(1);
  const row = rows[0];
  if ((row?.revision ?? 0) !== expectedRevision) return { conflict: await readCellarSnapshot(member, currentUser.id) };
  const stored = normaliseCellarPayload(row?.payload);
  // Do not let a client extend retention with a forged completion date. A genuinely
  // old unfinished sheet completed now starts its twelve months now, not on sheet date.
  incoming.data.counts = incoming.data.counts.map((count) => {
    const previous = stored.data.counts.find((entry) => entry.id === count.id);
    return { ...count, audit: previous?.audit, completedAt: previous?.status === "In progress" && count.status === "Complete" ? new Date().toISOString() : previous?.completedAt };
  });
  if (applyCellarRetention(incoming).changed) fail("Some entries are outside the retention period (12 months for completed counts, two months for wastage). Refresh to remove expired history; new entries must be within the retained period.");
  if (member.role !== "Group Admin") incoming.data.suppliers = stored.data.suppliers;
  if (!can(member.role, "view-prices", stored.rolePermissionOverrides)) {
    const savedProducts = new Map(stored.data.products.map((product) => [product.id, product]));
    const savedSuppliers = new Map(stored.data.suppliers.map((supplier) => [supplier.id, supplier]));
    const savedSales = new Map(stored.data.weeklySales.map((record) => [`${record.weekStart}:${record.siteId}:${record.productId}`, record]));
    const siteIds = member.role === "Group Admin" ? new Set(stored.data.sites.map((site) => site.id)) : new Set(member.siteIds);
    incoming = {
      ...incoming,
      data: {
        ...incoming.data,
        products: incoming.data.products.map((product) => {
          const saved = savedProducts.get(product.id);
          if (!saved) return product;
          return {
            ...product,
            cost: saved.cost,
            stock: { ...saved.stock, ...Object.fromEntries(Object.entries(product.stock).filter(([id]) => siteIds.has(id))) },
            opening: { ...saved.opening, ...Object.fromEntries(Object.entries(product.opening).filter(([id]) => siteIds.has(id))) },
            parBySite: { ...Object.fromEntries(Object.entries(saved.parBySite ?? {}).filter(([id]) => !siteIds.has(id))), ...Object.fromEntries(Object.entries(product.parBySite ?? {}).filter(([id]) => siteIds.has(id))) },
          };
        }),
        suppliers: incoming.data.suppliers.map((supplier) => ({ ...supplier, spend: savedSuppliers.get(supplier.id)?.spend ?? supplier.spend })),
        weeklySales: incoming.data.weeklySales.map((record) => {
          const saved = savedSales.get(`${record.weekStart}:${record.siteId}:${record.productId}`);
          return saved ? { ...record, netSales: saved.netSales, catalogueCost: saved.catalogueCost } : record;
        }),
        documents: restoreHiddenDocumentPrices(stored.data, incoming.data),
      },
      reviewDrafts: incoming.reviewDrafts.map((draft) => {
        const savedDraft = stored.reviewDrafts.find((saved) => saved.id === draft.id);
        // Unposted reviews exist only in reviewDrafts, not data.documents.
        // Restore their redacted prices from that draft before permission comparison.
        const source = savedDraft ? { ...stored.data, documents: [savedDraft.document] } : stored.data;
        const restoredDocument = restoreHiddenDocumentPrices(source, { ...stored.data, documents: [draft.document] })[0] ?? draft.document;
        return {
          ...draft,
          document: {
            ...restoredDocument,
            sourcePhotoId: savedDraft?.document.sourcePhotoId ?? restoredDocument.sourcePhotoId,
          },
        };
      }),
    };
  }
  const validated = await assertWorkspaceChanges(member, stored, incoming, { id: currentUser.id, name: currentUser.name });
  const merged = applyCellarRetention(validated).payload;
  // The 850KB guard above bounds the incoming request, not the stored ledger.
  // Count audits are server-owned and excluded from client snapshots. Capping
  // the merged payload here makes accumulated history block even tiny edits.
  // Preserve that history in Postgres; never truncate it to make a save fit.
  const nextRevision = expectedRevision + 1;

  if (!row) {
    const inserted = await db.insert(cellarWorkspace)
      .values({ groupId: member.groupId, payload: merged as unknown as Record<string, unknown>, revision: nextRevision })
      .onConflictDoNothing({ target: cellarWorkspace.groupId })
      .returning({ revision: cellarWorkspace.revision });
    if (!inserted.length) return { conflict: await readCellarSnapshot(member, currentUser.id) };
    return { revision: nextRevision };
  }

  const updated = await db.update(cellarWorkspace)
    .set({ payload: merged as unknown as Record<string, unknown>, revision: nextRevision, updatedAt: new Date() })
    .where(and(eq(cellarWorkspace.groupId, member.groupId), eq(cellarWorkspace.revision, expectedRevision)))
    .returning({ revision: cellarWorkspace.revision });
  if (!updated.length) return { conflict: await readCellarSnapshot(member, currentUser.id) };
  return { revision: nextRevision };
}

export async function createCellarInvite(input: { name: string; email: string; role: Role; siteIds: string[] }, groupId: string) {
  if (!groupId?.trim()) fail("Select an organisation.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member || !can(member.role, "manage-users")) fail("Only a Group Admin can invite staff.");
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Add a name and a valid email address.");
  if (!roles.includes(input.role)) fail("Choose a valid staff role.");
  const existingAccount = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  if (existingAccount.length && (await db.select({ id: cellarMembership.id }).from(cellarMembership).where(and(eq(cellarMembership.userId, existingAccount[0].id), eq(cellarMembership.groupId, groupId))).limit(1)).length) {
    fail("That account already belongs to this pub group.");
  }
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  const siteIds = [...new Set(input.siteIds)].filter((id) => snapshot.data.sites.some((site) => site.id === id));
  if (!siteIds.length) fail("Choose at least one pub for this staff member.");
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const inviteId = randomUUID();

  await db.delete(cellarInvite).where(and(eq(cellarInvite.groupId, member.groupId), eq(cellarInvite.email, email), isNull(cellarInvite.acceptedAt)));
  await db.insert(cellarInvite).values({
    id: inviteId,
    groupId: member.groupId,
    email,
    name,
    role: input.role,
    siteIds,
    tokenHash,
    invitedBy: currentUser.id,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });

  const inviteUrl = `${await siteUrl()}/invite/accept?token=${token}`;
  const safeName = name.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
  const safeGroup = member.groupName.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
  let emailSent = true;
  try {
    await sendEmailOrThrow({
      to: email,
      subject: `Join ${member.groupName} on CellarBook`,
      html: `<p>Hello ${safeName},</p><p>You’ve been invited to join ${safeGroup} on CellarBook as a ${input.role}.</p><p><a href="${inviteUrl}">Request access to your pub group</a></p><p>A Group Admin must approve your account before you can enter.</p><p>This invitation expires in seven days. If you weren’t expecting it, you can ignore this email.</p>`,
    });
  } catch {
    emailSent = false;
  }

  return { roster: await getGroupRoster(member.groupId), inviteUrl, emailSent };
}

export async function acceptCellarInvite(token: string) {
  const currentUser = await requireUser();
  if (!/^[a-f0-9]{64}$/.test(token)) fail("This invitation link is invalid or has expired.");
  const rows = await db.select().from(cellarInvite).where(eq(cellarInvite.tokenHash, createHash("sha256").update(token).digest("hex"))).limit(1);
  const invite = rows[0];
  if (!invite || invite.email.toLowerCase() !== currentUser.email.toLowerCase()) fail("Use the exact email address this invitation was sent to.");
  if (await getCellarMembership(currentUser.id, invite.groupId)) {
    await setActiveCellarOrganisation(invite.groupId);
    return { status: "joined" as const };
  }
  if (invite.acceptedAt || invite.expiresAt <= new Date()) fail("This invitation link is invalid or has expired. Ask the admin for a new invitation.");
  await db.insert(cellarJoinRequest).values({ id: randomUUID(), inviteId: invite.id, userId: currentUser.id })
    .onConflictDoNothing({ target: [cellarJoinRequest.inviteId, cellarJoinRequest.userId] });
  return { status: "pending" as const };
}

export async function listCellarJoinRequests(groupId: string) {
  const currentUser = await requireUser();
  if (!groupId) fail("Select an organisation.");
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member || member.groupId !== groupId || member.role !== "Group Admin") fail("Only a Group Admin can approve join requests.");
  const rows = await db.select({ id: cellarJoinRequest.id, name: user.name, email: user.email, emailVerified: user.emailVerified, accountCreatedAt: user.createdAt, requestedAt: cellarJoinRequest.createdAt, role: cellarInvite.role, siteIds: cellarInvite.siteIds, expiresAt: cellarInvite.expiresAt, acceptedAt: cellarInvite.acceptedAt })
    .from(cellarJoinRequest).innerJoin(cellarInvite, eq(cellarJoinRequest.inviteId, cellarInvite.id))
    .innerJoin(user, eq(cellarJoinRequest.userId, user.id)).where(eq(cellarInvite.groupId, groupId));
  return rows.filter((row) => !row.acceptedAt && row.expiresAt > new Date());
}

export async function reviewCellarJoinRequest(groupId: string, requestId: string, approve: boolean) {
  const currentUser = await requireUser();
  if (!groupId || !requestId || typeof approve !== "boolean") fail("Choose a valid join request.");
  await db.transaction(async (tx) => {
    // Recheck/lock admin membership inside the transaction, not just in the UI.
    const grants = await tx.select().from(cellarGlobalAdminGrant)
      .where(and(eq(cellarGlobalAdminGrant.userId, currentUser.id), isNull(cellarGlobalAdminGrant.revokedAt))).for("update");
    const admins = await tx.select().from(cellarMembership).where(and(eq(cellarMembership.userId, currentUser.id), eq(cellarMembership.groupId, groupId))).for("update");
    if (!grants.length && !admins.some((member) => member.role === "Group Admin")) fail("Only a Group Admin can approve join requests.");
    const requests = await tx.select().from(cellarJoinRequest).where(eq(cellarJoinRequest.id, requestId)).limit(1).for("update");
    const request = requests[0];
    if (!request) fail("This join request is no longer available.");
    const invitations = await tx.select().from(cellarInvite).where(and(eq(cellarInvite.id, request.inviteId), eq(cellarInvite.groupId, groupId))).limit(1).for("update");
    const invite = invitations[0];
    if (!invite) fail("This request does not belong to your organisation.");
    if (!approve) {
      // Rejection cancels the invitation too; the old link cannot request access again.
      await tx.delete(cellarInvite).where(eq(cellarInvite.id, invite.id));
      return;
    }
    const accounts = await tx.select({ email: user.email }).from(user).where(eq(user.id, request.userId)).limit(1).for("update");
    if (invite.acceptedAt || invite.expiresAt <= new Date() || accounts[0]?.email.toLowerCase() !== invite.email.toLowerCase()) fail("The invitation expired, changed or was already used. Send a new invitation.");
    if (!roles.includes(invite.role as Role)) fail("The invitation has an invalid role.");
    const workspaces = await tx.select({ payload: cellarWorkspace.payload }).from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).limit(1);
    const sites = normaliseCellarPayload(workspaces[0]?.payload).data.sites;
    const siteIds = invite.siteIds.filter((id) => sites.some((site) => site.id === id));
    if (!siteIds.length) fail("The assigned pubs no longer exist. Update the invitation first.");
    const existing = await tx.select({ id: cellarMembership.id }).from(cellarMembership).where(and(eq(cellarMembership.userId, request.userId), eq(cellarMembership.groupId, groupId))).limit(1);
    if (existing.length) fail("This account already has access. Review its existing membership instead.");
    await tx.insert(cellarMembership).values({ id: randomUUID(), groupId, userId: request.userId, role: invite.role, siteIds });
    await tx.update(cellarInvite).set({ acceptedAt: new Date() }).where(eq(cellarInvite.id, invite.id));
    await tx.delete(cellarJoinRequest).where(eq(cellarJoinRequest.inviteId, invite.id));
  });
  return getGroupRoster(groupId);
}

export async function updateCellarMember(input: { id: string; role: Role; siteIds: string[] }, groupId: string) {
  if (!groupId?.trim()) fail("Select an organisation.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member || !can(member.role, "manage-users")) fail("Only a Group Admin can change staff access.");
  const targetAccount = await db.select({ userId: cellarMembership.userId }).from(cellarMembership)
    .where(and(eq(cellarMembership.id, input.id), eq(cellarMembership.groupId, groupId))).limit(1);
  if (input.id.startsWith("global:") || (targetAccount[0] && await hasGlobalAdminAccess(targetAccount[0].userId))) fail("All-organisation access is managed by the platform owner on Customer organisations.");
  if (input.id === member.id) fail("You can’t change your own access here.");
  if (!roles.includes(input.role)) fail("Choose a valid staff role.");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  const siteIds = [...new Set(input.siteIds)].filter((id) => snapshot.data.sites.some((site) => site.id === id));
  if (!siteIds.length) fail("Choose at least one pub for this staff member.");
  const inviteRows = await db.select({ id: cellarInvite.id }).from(cellarInvite)
    .where(and(eq(cellarInvite.id, input.id), eq(cellarInvite.groupId, member.groupId), isNull(cellarInvite.acceptedAt))).limit(1);
  if (inviteRows.length) {
    await db.update(cellarInvite).set({ role: input.role, siteIds }).where(eq(cellarInvite.id, input.id));
    return getGroupRoster(member.groupId);
  }
  const updated = await db.update(cellarMembership).set({ role: input.role, siteIds })
    .where(and(eq(cellarMembership.id, input.id), eq(cellarMembership.groupId, member.groupId)))
    .returning({ id: cellarMembership.id });
  if (!updated.length) fail("That staff account is no longer on this team.");
  return getGroupRoster(member.groupId);
}

export async function removeCellarMember(id: string, groupId: string) {
  if (!groupId?.trim()) fail("Select an organisation.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member || !can(member.role, "manage-users")) fail("Only a Group Admin can remove staff.");
  const inviteRows = await db.select({ id: cellarInvite.id }).from(cellarInvite)
    .where(and(eq(cellarInvite.id, id), eq(cellarInvite.groupId, member.groupId), isNull(cellarInvite.acceptedAt))).limit(1);
  if (inviteRows.length) {
    await db.delete(cellarInvite).where(eq(cellarInvite.id, id));
    return getGroupRoster(member.groupId);
  }
  const target = await db.select({ userId: cellarMembership.userId, role: cellarMembership.role })
    .from(cellarMembership).where(and(eq(cellarMembership.id, id), eq(cellarMembership.groupId, member.groupId))).limit(1);
  if (id.startsWith("global:") || (target[0] && await hasGlobalAdminAccess(target[0].userId))) fail("All-organisation access is managed by the platform owner on Customer organisations.");
  if (!target.length || target[0].userId === currentUser.id) fail("Choose another staff account to remove.");
  if (target[0].role === "Group Admin") {
    const admins = await db.select({ id: cellarMembership.id }).from(cellarMembership)
      .where(and(eq(cellarMembership.groupId, member.groupId), eq(cellarMembership.role, "Group Admin")));
    if (admins.length <= 1) fail("Keep at least one Group Admin on the team.");
  }
  await db.delete(cellarMembership).where(and(eq(cellarMembership.id, id), eq(cellarMembership.groupId, member.groupId)));
  return getGroupRoster(member.groupId);
}

export async function startCellarPhotoUpload(input: { filename: string; contentType: string; size: number; siteId: string; documentType: DocumentType }, groupId: string) {
  if (!groupId?.trim()) fail("Select an organisation.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Join your pub group before uploading paperwork.");
  if (!allowedUploadTypes.has(input.contentType) || !Number.isInteger(input.size) || input.size <= 0 || input.size > 8 * 1024 * 1024) {
    fail("Choose a JPEG, PNG, WebP or GIF photo under 8 MB.");
  }
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  if (!snapshot.allowedSiteIds.includes(input.siteId) || !canUpload(member.role, input.documentType, snapshot.rolePermissionOverrides)) fail("Your role can’t upload paperwork for this pub.");
  return createUploadUrl({ filename: input.filename.slice(0, 120), contentType: input.contentType, size: input.size });
}

export async function setGlobalAdminAccess(targetUserId: string, enabled: boolean) {
  const currentUser = await requireUser();
  if (!canManageCustomerOrganisations(currentUser)) fail("Only the configured platform owner can manage all-organisation access.");
  if (typeof targetUserId !== "string" || !targetUserId.trim() || typeof enabled !== "boolean") fail("Choose a valid Group Admin and access setting.");
  await db.transaction(async (tx) => {
    // Serialize toggles for this account. A new grant is a separate audit row.
    const accounts = await tx.select({ id: user.id }).from(user).where(eq(user.id, targetUserId)).for("update");
    if (!accounts.length) fail("That staff account no longer exists.");
    const grants = await tx.select().from(cellarGlobalAdminGrant)
      .where(and(eq(cellarGlobalAdminGrant.userId, targetUserId), isNull(cellarGlobalAdminGrant.revokedAt))).for("update");
    if (enabled) {
      if (grants.length) return;
      const admins = await tx.select({ id: cellarMembership.id }).from(cellarMembership)
        .where(and(eq(cellarMembership.userId, targetUserId), eq(cellarMembership.role, "Group Admin"))).for("update");
      if (!admins.length) fail("Choose an existing Group Admin. Invitations and other staff roles cannot receive this grant.");
      await tx.insert(cellarGlobalAdminGrant).values({ id: randomUUID(), userId: targetUserId, grantedBy: currentUser.id });
    } else {
      await tx.update(cellarGlobalAdminGrant).set({ revokedAt: new Date(), revokedBy: currentUser.id })
        .where(and(eq(cellarGlobalAdminGrant.userId, targetUserId), isNull(cellarGlobalAdminGrant.revokedAt)));
    }
  });
  return globalAdminCandidates();
}

/** Saved history only, authorised independently of the selected organisation cookie. */
export async function getStockCountHistory(groupId: string, countId: string) {
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member || member.groupId !== groupId) fail("You no longer have access to this organisation.");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  if (!can(member.role, "stock-take", snapshot.rolePermissionOverrides)) fail("Your role can’t view stocktake history.");
  const count = snapshot.data.counts.find((entry) => entry.id === countId);
  if (!count) fail("This stocktake is not in your assigned pubs.");
  const rows = await db.select({ payload: cellarWorkspace.payload }).from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).limit(1);
  return normaliseCellarPayload(rows[0]?.payload).data.counts.find((entry) => entry.id === countId)?.audit ?? [];
}
