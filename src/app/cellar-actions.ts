"use server";

import { cookies } from "next/headers";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { cellarGroup, cellarInvite, cellarJoinRequest, cellarMembership, cellarWorkspace, user } from "@/db/schema";
import {
  can,
  normaliseRolePermissionOverrides,
  permissionActions,
  roles,
  type CellarState,
  type DocumentType,
  type Role,
  type TeamMember,
} from "@/lib/cellar-data";
import { requireUser } from "@/lib/auth";
import { createUploadUrl } from "@/lib/storage";
import { sendEmailOrThrow } from "@/lib/email";
import { productServesSites, wastageRecordStockQuantity } from "@/lib/cellar-site-stock";
import { productsForSiteCount } from "@/lib/cellar-count-products";
import { siteUrl } from "@/lib/site";
import {
  emptyCellarPayload,
  getCellarMembership,
  getCellarMemberships,
  hasPendingCellarJoinRequest, hasOpenCellarInvitation,
  setActiveCellarOrganisation,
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

function mergeProductSiteValues(current: CellarState["products"], next: CellarState["products"], siteIds: Set<string>, allowBaselineUpdates: boolean) {
  const nextById = new Map(next.map((product) => [product.id, product]));
  return current.map((product) => {
    const updated = nextById.get(product.id);
    if (!updated) return product;
    return {
      ...product,
      stock: { ...product.stock, ...Object.fromEntries(Object.entries(updated.stock).filter(([id]) => siteIds.has(id))) },
      opening: allowBaselineUpdates ? { ...product.opening, ...Object.fromEntries(Object.entries(updated.opening).filter(([id]) => siteIds.has(id))) } : product.opening,
      parBySite: allowBaselineUpdates ? { ...product.parBySite, ...Object.fromEntries(Object.entries(updated.parBySite ?? {}).filter(([id]) => siteIds.has(id))) } : product.parBySite,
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
): Promise<CellarPayload> {
  const overrides = normaliseRolePermissionOverrides(stored.rolePermissionOverrides);
  const allowedSiteIds = member.role === "Group Admin"
    ? new Set(stored.data.sites.map((site) => site.id).concat(incoming.data.sites.map((site) => site.id)))
    : new Set(member.siteIds);
  const inScope = (siteId: string) => allowedSiteIds.has(siteId);
  const admin = member.role === "Group Admin";
  const nextData: CellarState = { ...stored.data };

  if (admin) {
    nextData.sites = incoming.data.sites;
  } else if (!same(stored.data.sites.filter((site) => inScope(site.id)), incoming.data.sites)) {
    if (!can(member.role, "edit", overrides)) fail("Your role can’t change pub setup.");
    const incomingById = new Map(incoming.data.sites.map((site) => [site.id, site]));
    const scopedSites = stored.data.sites.filter((site) => inScope(site.id));
    if (incoming.data.sites.length !== scopedSites.length || scopedSites.some((site) => !incomingById.has(site.id))) fail("Only the Group Admin can add or remove pubs.");
    nextData.sites = stored.data.sites.map((site) => {
      const updated = incomingById.get(site.id);
      if (!updated || !inScope(site.id)) return site;
      if (!same({ ...site, draughtLines: undefined }, { ...updated, draughtLines: undefined })) fail("Only the Group Admin can change pub details.");
      return { ...site, draughtLines: updated.draughtLines };
    });
  }

  if (admin) {
    nextData.products = incoming.data.products;
    nextData.suppliers = incoming.data.suppliers;
    nextData.cocktailRecipes = incoming.data.cocktailRecipes;
  } else {
    const productStockChanged = stored.data.products.some((product) => {
      const next = incoming.data.products.find((item) => item.id === product.id);
      if (!next) return false;
      const keys = [...allowedSiteIds];
      return keys.some((id) => product.stock[id] !== next.stock[id] || product.opening[id] !== next.opening[id] || product.parBySite?.[id] !== next.parBySite?.[id]);
    });
    const productBaselineChanged = stored.data.products.some((product) => {
      const next = incoming.data.products.find((item) => item.id === product.id);
      return Boolean(next && [...allowedSiteIds].some((id) => product.opening[id] !== next.opening[id] || product.parBySite?.[id] !== next.parBySite?.[id]));
    });
    if (productBaselineChanged && !can(member.role, "stock-take", overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t change opening stock or par levels.");
    if (productStockChanged && !can(member.role, "stock-take", overrides) && !can(member.role, "approve", overrides) && !can(member.role, "record-wastage", overrides) && !can(member.role, "transfer-stock", overrides)) fail("Your role can’t update stock records.");
    nextData.products = mergeProductSiteValues(stored.data.products, incoming.data.products, allowedSiteIds, can(member.role, "stock-take", overrides) || can(member.role, "approve", overrides));
    if (can(member.role, "manage-products", overrides)) {
      if (!can(member.role, "view-prices", overrides)) fail("Product management requires View prices to avoid overwriting hidden costs.");
      const incomingById = new Map(incoming.data.products.map((product) => [product.id, product]));
      if (stored.data.products.some((product) => stored.data.suppliers.some((supplier) => supplier.id === product.supplierId && supplier.sites.some(inScope)) && !incomingById.has(product.id))) fail("Retire products instead of deleting catalogue records.");
      const accessibleSupplier = (id: string) => stored.data.suppliers.some((supplier) => supplier.id === id && !supplier.archived && supplier.sites.some(inScope));
      const scopedMap = (values: Record<string, number> | undefined) => Object.fromEntries(Object.entries(values ?? {}).filter(([id]) => inScope(id)));
      nextData.products = nextData.products.map((product) => {
        const updated = incomingById.get(product.id);
        if (!updated) return product;
        const details = Object.fromEntries(Object.entries(updated).filter(([key]) => !["stock", "opening", "parBySite"].includes(key)));
        const oldDetails = Object.fromEntries(Object.entries(product).filter(([key]) => !["stock", "opening", "parBySite"].includes(key)));
        if (same(details, oldDetails)) return product;
        if (product.recipeId || updated.recipeId || !accessibleSupplier(product.supplierId) || !accessibleSupplier(updated.supplierId)) fail("You can only edit ordinary products from suppliers serving your assigned pubs.");
        return { ...updated, stock: product.stock, opening: product.opening, parBySite: product.parBySite };
      });
      const existingIds = new Set(stored.data.products.map((product) => product.id));
      for (const product of incoming.data.products.filter((product) => !existingIds.has(product.id))) {
        if (product.recipeId || !accessibleSupplier(product.supplierId)) fail("Choose a supplier serving your assigned pubs.");
        if (Object.values(product.stock).some((quantity) => quantity !== 0) || Object.values(product.opening).some((quantity) => quantity !== 0)) fail("New products must start with zero stock; use a stock take for opening balances.");
        nextData.products.push({ ...product, stock: scopedMap(product.stock), opening: scopedMap(product.opening), parBySite: scopedMap(product.parBySite) });
      }
    }
    if (!same(stored.data.suppliers, incoming.data.suppliers)) fail("Only the Group Admin can update supplier details.");
    const recipesChanged = !same(scopedRecipeActivity(stored.data.cocktailRecipes, allowedSiteIds), scopedRecipeActivity(incoming.data.cocktailRecipes, allowedSiteIds));
    if (recipesChanged && !can(member.role, "record-wastage", overrides)) fail("Your role can’t update cocktail records.");
    const savedRecipeIds = new Set(stored.data.cocktailRecipes.map((recipe) => recipe.id));
    if (incoming.data.cocktailRecipes.some((recipe) => !savedRecipeIds.has(recipe.id))) fail("Only the Group Admin can add cocktail recipes.");
    nextData.cocktailRecipes = mergeScopedRecipes(stored.data.cocktailRecipes, incoming.data.cocktailRecipes, allowedSiteIds);
  }

  const currentDocs = stored.data.documents.filter((document) => inScope(document.siteId));
  const nextDocs = incoming.data.documents.filter((document) => inScope(document.siteId));
  if (!same(currentDocs, nextDocs)) {
    const currentById = new Map(currentDocs.map((document) => [document.id, document]));
    const nextById = new Map(nextDocs.map((document) => [document.id, document]));
    for (const document of nextDocs) {
      const previous = currentById.get(document.id);
      if (!previous) {
        if (!nextData.suppliers.some((supplier) => supplier.id === document.supplierId && !supplier.archived && supplier.sites.includes(document.siteId))) fail("Choose a supplier assigned to the document’s pub.");
        const existingReview = stored.reviewDrafts.some((draft) => draft.document.id === document.id && draft.document.siteId === document.siteId && draft.document.type === document.type);
        const canReview = existingReview && (can(member.role, "edit", overrides) || can(member.role, "approve", overrides));
        if (!canUpload(member.role, document.type, overrides) && !canReview) fail("Your role can’t add this paperwork.");
        if (document.status === "Approved" && !can(member.role, "approve", overrides)) fail("Your role can’t approve paperwork.");
      } else if (document.status === "Approved" && previous.status !== "Approved") {
        if (!can(member.role, "approve", overrides)) fail("Your role can’t approve paperwork.");
      } else if (!same({ ...document, comments: previous.comments }, previous)) {
        if (!can(member.role, "edit", overrides) && !canUpload(member.role, document.type, overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t edit this paperwork.");
      } else if (!same(document, previous) && !can(member.role, "stock-take", overrides) && !can(member.role, "edit", overrides) && !canUpload(member.role, document.type, overrides) && !can(member.role, "approve", overrides)) {
        fail("Your role can’t edit this paperwork.");
      }
    }
    if (!admin && [...currentById.keys()].some((id) => !nextById.has(id))) fail("Only the Group Admin can remove paperwork.");
    const merged = mergeScoped(stored.data.documents, nextDocs, (document) => inScope(document.siteId));
    nextData.documents = can(member.role, "view-prices", overrides) ? merged : restoreHiddenDocumentPrices(stored.data, { ...stored.data, documents: merged });
  }

  const currentCounts = stored.data.counts.filter((count) => inScope(count.siteId));
  const nextCounts = incoming.data.counts.filter((count) => inScope(count.siteId));
  if (!admin && currentCounts.some((count) => !nextCounts.some((next) => next.id === count.id))) fail("Only a Group Admin can delete stocktakes.");
  const existingCountIds = new Set(stored.data.counts.map((count) => count.id));
  for (const count of nextCounts.filter((item) => !existingCountIds.has(item.id))) {
    const eligible = new Set(productsForSiteCount(nextData.products, nextData.suppliers, count.siteId).map((product) => product.id));
    if (!nextData.sites.some((site) => site.id === count.siteId) || [...Object.keys(count.quantities), ...Object.keys(count.expected)].some((id) => !eligible.has(id))) {
      fail("New stock takes can only include products from active suppliers assigned to that pub. Refresh supplier assignments before starting a new count.");
    }
  }
  if (!same(currentCounts, nextCounts)) {
    if (!can(member.role, "stock-take", overrides)) fail("Your role can’t record stock takes.");
    nextData.counts = mergeScoped(stored.data.counts, nextCounts, (count) => inScope(count.siteId));
  }

  const currentTransfers = stored.data.transfers.filter((record) => inScope(record.fromSiteId) && inScope(record.toSiteId));
  const nextTransfers = incoming.data.transfers.filter((record) => inScope(record.fromSiteId) && inScope(record.toSiteId));
  const oldTransferIds = new Set(stored.data.transfers.map((record) => record.id));
  for (const transfer of nextTransfers.filter((record) => !oldTransferIds.has(record.id))) {
    const product = nextData.products.find((item) => item.id === transfer.productId);
    if (!product || !productServesSites(product, nextData.suppliers, [transfer.fromSiteId]) || !productServesSites(product, nextData.suppliers, [transfer.toSiteId])) fail("Connect the product’s supplier to both pubs before recording this transfer.");
  }
  if (!same(currentTransfers, nextTransfers)) {
    if (!can(member.role, "transfer-stock", overrides)) fail("Your role can’t transfer stock.");
    nextData.transfers = mergeScoped(stored.data.transfers, nextTransfers, (record) => inScope(record.fromSiteId) && inScope(record.toSiteId));
  }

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

  const currentWastage = stored.operations.wastage.filter((record) => inScope(record.siteId));
  const nextWastage = incoming.operations.wastage.filter((record) => inScope(record.siteId));
  const currentCleaning = stored.operations.cleaning.filter((record) => inScope(record.siteId));
  const nextCleaning = incoming.operations.cleaning.filter((record) => inScope(record.siteId));
  const oldWastageIds = new Set(stored.operations.wastage.map((record) => record.id));
  for (const record of nextWastage.filter((item) => !oldWastageIds.has(item.id))) {
    const product = nextData.products.find((item) => item.id === record.productId && !item.archived);
    if (!product || !productServesSites(product, nextData.suppliers, [record.siteId]) || wastageRecordStockQuantity(product, record) === null) fail("Wastage needs an eligible product/supplier for this pub and valid container/case details.");
  }
  if (!same(currentWastage, nextWastage) || !same(currentCleaning, nextCleaning)) {
    if (!can(member.role, "record-wastage", overrides)) fail("Your role can’t record wastage or line cleaning.");
  }

  const currentDrafts = stored.reviewDrafts.filter((draft) => inScope(draft.document.siteId));
  const nextDrafts = incoming.reviewDrafts.filter((draft) => inScope(draft.document.siteId));
  const currentDraftById = new Map(currentDrafts.map((draft) => [draft.id, draft]));
  const nextDraftById = new Map(nextDrafts.map((draft) => [draft.id, draft]));
  if (!same(currentDrafts, nextDrafts)) {
    for (const draft of nextDrafts) {
      const previous = currentDraftById.get(draft.id);
      if (!previous && !canUpload(member.role, draft.document.type, overrides)) fail("Your role can’t create new document reviews.");
      if ((!previous || !same(previous, draft)) && !can(member.role, "edit", overrides) && !canUpload(member.role, draft.document.type, overrides) && !can(member.role, "approve", overrides)) fail("Your role can’t update document reviews.");
    }
    if (!admin && [...currentDraftById.keys()].some((id) => !nextDraftById.has(id))) fail("Only the Group Admin can remove document reviews.");
  }
  const mergedDrafts = mergeScoped(stored.reviewDrafts, nextDrafts, (draft) => inScope(draft.document.siteId));

  return {
    data: { ...nextData, users: [] },
    reviewDrafts: mergedDrafts,
    operations: {
      wastage: mergeScoped(stored.operations.wastage, nextWastage, (record) => inScope(record.siteId)),
      cleaning: mergeScoped(stored.operations.cleaning, nextCleaning, (record) => inScope(record.siteId)),
    },
    rolePermissionOverrides: admin ? incoming.rolePermissionOverrides : stored.rolePermissionOverrides,
  };
}

function isVerifiedPlatformOwner(currentUser: { email: string; emailVerified: boolean }): boolean {
  const ownerEmail = process.env.CELLARBOOK_OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(ownerEmail && currentUser.emailVerified && currentUser.email.trim().toLowerCase() === ownerEmail);
}

export async function rememberCellarPub(groupId: string, siteId: string) {
  const currentUser = await requireUser();
  if (!groupId || !siteId) fail("Choose an organisation and pub.");
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Your staff access is no longer active.");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  if (!snapshot.allowedSiteIds.includes(siteId) && !(siteId === "group" && member.role === "Group Admin")) fail("This pub is outside your assigned sites.");
  (await cookies()).set("cellarbook-pub", JSON.stringify({ userId: currentUser.id, groupId, siteId }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return { siteId };
}

export async function switchCellarOrganisation(groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("You don’t have access to this organisation.");
  await setActiveCellarOrganisation(member.groupId);
  return { groupId: member.groupId };
}

export async function createCellarGroup(name: string, importedPayload?: unknown) {
  const currentUser = await requireUser();
  if (await hasPendingCellarJoinRequest(currentUser.id) || await hasOpenCellarInvitation(currentUser.email)) fail("Your invitation is waiting for admin approval. Do not create a new pub group.");
  const memberships = await getCellarMemberships(currentUser.id);
  if (memberships.length && !isVerifiedPlatformOwner(currentUser)) {
    fail("Only the verified platform owner can create additional customer organisations.");
  }
  if (memberships.length && importedPayload !== undefined) fail("New customer organisations must start empty.");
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

  await db.transaction(async (tx) => {
    await tx.insert(cellarGroup).values({ id: groupId, name: groupName, createdBy: currentUser.id });
    await tx.insert(cellarMembership).values({ id: memberId, groupId, userId: currentUser.id, role: "Group Admin", siteIds: rosterMember.sites });
    await tx.insert(cellarWorkspace).values({ groupId, payload: payload as unknown as Record<string, unknown>, revision: 1 });
  });

  await setActiveCellarOrganisation(groupId);
  return { success: true, groupId };
}

export async function getCellarSnapshot(groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Set up your pub group before opening the shared ledger.");
  return readCellarSnapshot(member, currentUser.id);
}

export async function saveCellarSnapshot(payloadValue: unknown, expectedRevision: number, groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Your staff access is no longer active.");
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail("Refresh CellarBook before saving these changes.");
  if (jsonSize(payloadValue) > 850_000) fail("These records are too large to save together.");

  let incoming = normaliseCellarPayload(payloadValue);
  const rows = await db.select({ payload: cellarWorkspace.payload, revision: cellarWorkspace.revision })
    .from(cellarWorkspace).where(eq(cellarWorkspace.groupId, member.groupId)).limit(1);
  const row = rows[0];
  if ((row?.revision ?? 0) !== expectedRevision) return { conflict: await readCellarSnapshot(member, currentUser.id) };
  const stored = normaliseCellarPayload(row?.payload);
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
            parBySite: { ...saved.parBySite, ...Object.fromEntries(Object.entries(product.parBySite ?? {}).filter(([id]) => siteIds.has(id))) },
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
        const restoredDocument = restoreHiddenDocumentPrices(stored.data, { ...stored.data, documents: [draft.document] })[0] ?? draft.document;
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
  const merged = await assertWorkspaceChanges(member, stored, incoming);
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

export async function createCellarInvite(input: { name: string; email: string; role: Role; siteIds: string[]; groupId: string }) {
  if (typeof input.groupId !== "string" || !input.groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, input.groupId);
  if (!member) fail("Your staff access is no longer active.");
  await requireStaffManager(member, currentUser.id, undefined, input.role, input.siteIds);
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Add a name and a valid email address.");
  if (!roles.includes(input.role)) fail("Choose a valid staff role.");
  const existingAccount = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  if (existingAccount.length && (await db.select({ id: cellarMembership.id }).from(cellarMembership).where(and(eq(cellarMembership.userId, existingAccount[0].id), eq(cellarMembership.groupId, member.groupId))).limit(1)).length) {
    fail("That account already belongs to this organisation.");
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
      html: `<p>Hello ${safeName},</p><p>You’ve been invited to join ${safeGroup} on CellarBook as a ${input.role}.</p><p><a href="${inviteUrl}">Request access to your pub group</a></p><p>Sign in with this email, then request access. A Group Admin must approve your account before you can enter.</p><p>This invitation expires in seven days. If you weren’t expecting it, you can ignore this email.</p>`,
    });
  } catch {
    emailSent = false;
  }

  return { roster: await managedRoster(member), inviteUrl, emailSent };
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
  if (!member || member.role !== "Group Admin") fail("Only a Group Admin can approve join requests.");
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
    const admins = await tx.select().from(cellarMembership).where(and(eq(cellarMembership.userId, currentUser.id), eq(cellarMembership.groupId, groupId))).for("update");
    if (!admins.some((member) => member.role === "Group Admin")) fail("Only a Group Admin can approve join requests.");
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
  return { success: true };
}

async function managedRoster(member: NonNullable<Awaited<ReturnType<typeof getCellarMembership>>>) {
  const roster = await getGroupRoster(member.groupId);
  return member.role === "Group Admin" ? roster : roster.filter((person) => person.id === member.id || (person.role !== "Group Admin" && person.sites.length > 0 && person.sites.every((id) => member.siteIds.includes(id))));
}

async function requireStaffManager(member: NonNullable<Awaited<ReturnType<typeof getCellarMembership>>>, userId: string, targetId?: string, nextRole?: Role, siteIds?: string[]) {
  const snapshot = await readCellarSnapshot(member, userId);
  if (!can(member.role, "manage-users", snapshot.rolePermissionOverrides)) fail("Your role can’t manage staff.");
  if (member.role === "Group Admin") return;
  if (nextRole === "Group Admin") fail("Only a Group Admin can grant Group Admin access.");
  if (targetId === member.id) fail("You can’t change your own access.");
  const roster = await getGroupRoster(member.groupId);
  const target = targetId ? roster.find((person) => person.id === targetId) : undefined;
  if (targetId && (!target || target.role === "Group Admin" || target.sites.some((id) => !member.siteIds.includes(id)))) fail("You can only manage non-admin staff wholly within your assigned pubs.");
  if (siteIds?.some((id) => !member.siteIds.includes(id))) fail("You can only assign your own accessible pubs.");
  if (nextRole && permissionActions.some((action) => can(nextRole, action, snapshot.rolePermissionOverrides) && !can(member.role, action, snapshot.rolePermissionOverrides))) fail("You can’t grant a role with permissions beyond your own.");
}

export async function refreshCellarRoster(groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Select an organisation before opening the team.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Your staff access is no longer active.");
  await requireStaffManager(member, currentUser.id);
  return managedRoster(member);
}

export async function updateCellarMember(input: { id: string; role: Role; siteIds: string[]; groupId: string }) {
  if (typeof input.groupId !== "string" || !input.groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, input.groupId);
  if (!member) fail("Your staff access is no longer active.");
  await requireStaffManager(member, currentUser.id, input.id, input.role, input.siteIds);
  if (input.id === member.id) fail("You can’t change your own access here.");
  if (!roles.includes(input.role)) fail("Choose a valid staff role.");
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  const siteIds = [...new Set(input.siteIds)].filter((id) => snapshot.data.sites.some((site) => site.id === id));
  if (!siteIds.length) fail("Choose at least one pub for this staff member.");
  const inviteRows = await db.select({ id: cellarInvite.id }).from(cellarInvite)
    .where(and(eq(cellarInvite.id, input.id), eq(cellarInvite.groupId, member.groupId), isNull(cellarInvite.acceptedAt))).limit(1);
  if (inviteRows.length) {
    await db.update(cellarInvite).set({ role: input.role, siteIds }).where(eq(cellarInvite.id, input.id));
    return managedRoster(member);
  }
  const updated = await db.update(cellarMembership).set({ role: input.role, siteIds })
    .where(and(eq(cellarMembership.id, input.id), eq(cellarMembership.groupId, member.groupId)))
    .returning({ id: cellarMembership.id });
  if (!updated.length) fail("That staff account is no longer on this team.");
  return managedRoster(member);
}

export async function removeCellarMember(id: string, groupId: string) {
  if (typeof groupId !== "string" || !groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, groupId);
  if (!member) fail("Your staff access is no longer active.");
  await requireStaffManager(member, currentUser.id, id);
  const inviteRows = await db.select({ id: cellarInvite.id }).from(cellarInvite)
    .where(and(eq(cellarInvite.id, id), eq(cellarInvite.groupId, member.groupId), isNull(cellarInvite.acceptedAt))).limit(1);
  if (inviteRows.length) {
    await db.delete(cellarInvite).where(eq(cellarInvite.id, id));
    return managedRoster(member);
  }
  const target = await db.select({ userId: cellarMembership.userId, role: cellarMembership.role })
    .from(cellarMembership).where(and(eq(cellarMembership.id, id), eq(cellarMembership.groupId, member.groupId))).limit(1);
  if (!target.length || target[0].userId === currentUser.id) fail("Choose another staff account to remove.");
  if (target[0].role === "Group Admin") {
    const admins = await db.select({ id: cellarMembership.id }).from(cellarMembership)
      .where(and(eq(cellarMembership.groupId, member.groupId), eq(cellarMembership.role, "Group Admin")));
    if (admins.length <= 1) fail("Keep at least one Group Admin on the team.");
  }
  await db.delete(cellarMembership).where(and(eq(cellarMembership.id, id), eq(cellarMembership.groupId, member.groupId)));
  return managedRoster(member);
}

export async function startCellarPhotoUpload(input: { filename: string; contentType: string; size: number; siteId: string; documentType: DocumentType; groupId: string }) {
  if (typeof input.groupId !== "string" || !input.groupId.trim()) fail("Refresh CellarBook to select an organisation before continuing.");
  const currentUser = await requireUser();
  const member = await getCellarMembership(currentUser.id, input.groupId);
  if (!member) fail("Join your pub group before uploading paperwork.");
  if (!allowedUploadTypes.has(input.contentType) || !Number.isInteger(input.size) || input.size <= 0 || input.size > 8 * 1024 * 1024) {
    fail("Choose a JPEG, PNG, WebP or GIF photo under 8 MB.");
  }
  const snapshot = await readCellarSnapshot(member, currentUser.id);
  if (!snapshot.allowedSiteIds.includes(input.siteId) || !canUpload(member.role, input.documentType, snapshot.rolePermissionOverrides)) fail("Your role can’t upload paperwork for this pub.");
  return createUploadUrl({ filename: input.filename.slice(0, 120), contentType: input.contentType, size: input.size });
}
