import "server-only";
import { applyCellarRetention } from "@/lib/cellar-retention";

import { cookies } from "next/headers";
import { and, asc, eq, gt, isNull } from "drizzle-orm";

import { db } from "@/db";
import { hasGlobalAdminAccess } from "@/lib/cellar-global-access";
import { cellarGlobalAdminGrant, cellarGroup, cellarInvite, cellarJoinRequest, cellarMembership, cellarWorkspace, user } from "@/db/schema";
import {
  can,
  createEmptyState,
  getDefaultDraughtLines,
  normaliseRolePermissionOverrides,
  roles,
  type CellarState,
  type Role,
  type RolePermissionOverrides,
  type TeamMember,
  type UploadReviewDraft,
} from "@/lib/cellar-data";
import { EMPTY_OPERATIONS_STORE, type OperationsStore } from "@/lib/cellar-operations";

export interface CellarPayload {
  data: CellarState;
  reviewDrafts: UploadReviewDraft[];
  operations: OperationsStore;
  rolePermissionOverrides: RolePermissionOverrides;
}

export interface CellarSnapshot extends CellarPayload {
  groupId: string;
  revision: number;
  groupName: string;
  role: Role;
  memberName: string;
  memberEmail: string;
  memberId: string;
  allowedSiteIds: string[];
}

export interface CellarMembershipRecord {
  id: string;
  groupId: string;
  userId: string;
  role: Role;
  siteIds: string[];
  groupName: string;
}

export function emptyCellarPayload(): CellarPayload {
  return {
    data: createEmptyState(),
    reviewDrafts: [],
    operations: EMPTY_OPERATIONS_STORE,
    rolePermissionOverrides: {},
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normaliseCellarPayload(value: unknown): CellarPayload {
  const source = isObject(value) ? value : {};
  const savedData = isObject(source.data) ? source.data : {};
  const base = createEmptyState();
  const data = {
    ...base,
    ...savedData,
    sites: Array.isArray(savedData.sites)
      ? savedData.sites.map((site) => ({
          ...site,
          draughtLines: Array.isArray(site.draughtLines)
            ? site.draughtLines
            : getDefaultDraughtLines(site.id, Array.isArray(savedData.products) ? savedData.products : []),
        }))
      : [],
    suppliers: Array.isArray(savedData.suppliers) ? savedData.suppliers : [],
    documents: Array.isArray(savedData.documents) ? savedData.documents : [],
    products: Array.isArray(savedData.products) ? savedData.products : [],
    cocktailRecipes: Array.isArray(savedData.cocktailRecipes) ? savedData.cocktailRecipes : [],
    counts: Array.isArray(savedData.counts) ? savedData.counts : [],
    transfers: Array.isArray(savedData.transfers) ? savedData.transfers : [],
    weeklySales: Array.isArray(savedData.weeklySales) ? savedData.weeklySales : [],
    users: [],
    threshold: typeof savedData.threshold === "number" ? savedData.threshold : base.threshold,
  } as CellarState;
  const savedOperations = isObject(source.operations) ? source.operations : {};

  return {
    data,
    reviewDrafts: Array.isArray(source.reviewDrafts) ? source.reviewDrafts as UploadReviewDraft[] : [],
    operations: {
      wastage: Array.isArray(savedOperations.wastage) ? savedOperations.wastage as OperationsStore["wastage"] : [],
      cleaning: Array.isArray(savedOperations.cleaning) ? savedOperations.cleaning as OperationsStore["cleaning"] : [],
    },
    rolePermissionOverrides: normaliseRolePermissionOverrides(source.rolePermissionOverrides),
  };
}

export const ACTIVE_ORGANISATION_COOKIE = "cellarbook-organisation";

export async function getCellarMemberships(userId: string): Promise<CellarMembershipRecord[]> {
  const rows = await db
    .select({
      id: cellarMembership.id,
      groupId: cellarMembership.groupId,
      userId: cellarMembership.userId,
      role: cellarMembership.role,
      siteIds: cellarMembership.siteIds,
      groupName: cellarGroup.name,
    })
    .from(cellarMembership)
    .innerJoin(cellarGroup, eq(cellarMembership.groupId, cellarGroup.id))
    .where(eq(cellarMembership.userId, userId))
    .orderBy(asc(cellarMembership.createdAt), asc(cellarMembership.id));
  const memberships = rows.filter((row) => roles.includes(row.role as Role))
    .map((row) => ({ ...row, role: row.role as Role, siteIds: row.siteIds ?? [] }));
  if (!await hasGlobalAdminAccess(userId)) return memberships;
  // Derive access, never fan out permanent memberships. Future organisations
  // appear automatically; revocation restores the original scoped memberships.
  const groups = await db.select().from(cellarGroup).orderBy(asc(cellarGroup.createdAt), asc(cellarGroup.id));
  return groups.map((group) => ({
    id: memberships.find((member) => member.groupId === group.id)?.id ?? `global:${userId}:${group.id}`,
    groupId: group.id, userId, role: "Group Admin", siteIds: [], groupName: group.name,
  }));
}

export async function getCellarMembership(userId: string, groupId?: string): Promise<CellarMembershipRecord | null> {
  // A cookie is only a preference, never proof of access. Bound actions pass
  // their rendered organisation explicitly so another tab cannot redirect writes.
  if (groupId !== undefined && !groupId.trim()) return null;
  const selectedId = groupId ?? (await cookies()).get(ACTIVE_ORGANISATION_COOKIE)?.value;
  const memberships = await getCellarMemberships(userId);
  if (selectedId) return memberships.find((member) => member.groupId === selectedId) ?? null;
  return memberships[0] ?? null;
}

export async function setActiveCellarOrganisation(groupId: string): Promise<void> {
  (await cookies()).set(ACTIVE_ORGANISATION_COOKIE, groupId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function getGroupRoster(groupId: string): Promise<TeamMember[]> {
  const members = await db
    .select({
      id: cellarMembership.id,
      userId: cellarMembership.userId,
      name: user.name,
      email: user.email,
      role: cellarMembership.role,
      sites: cellarMembership.siteIds,
    })
    .from(cellarMembership)
    .innerJoin(user, eq(cellarMembership.userId, user.id))
    .where(eq(cellarMembership.groupId, groupId));

  const globalAdmins = await db.select({ userId: user.id, name: user.name, email: user.email })
    .from(cellarGlobalAdminGrant).innerJoin(user, eq(cellarGlobalAdminGrant.userId, user.id))
    .where(isNull(cellarGlobalAdminGrant.revokedAt));
  const globalIds = new Set(globalAdmins.map((admin) => admin.userId));
  const globalMemberIds = new Set(members.filter((member) => globalIds.has(member.userId)).map((member) => member.id));

  const invitations = await db
    .select({ id: cellarInvite.id, name: cellarInvite.name, email: cellarInvite.email, role: cellarInvite.role, sites: cellarInvite.siteIds })
    .from(cellarInvite)
    .where(and(eq(cellarInvite.groupId, groupId), isNull(cellarInvite.acceptedAt), gt(cellarInvite.expiresAt, new Date())));

  return [
    ...members.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      role: (globalMemberIds.has(member.id) ? "Group Admin" : member.role) as Role,
      sites: member.sites ?? [],
      allOrganisations: globalMemberIds.has(member.id),
      lastActive: globalMemberIds.has(member.id) ? "All organisations · owner-managed" : "Staff account",
      status: "Active" as const,
    })),
    ...globalAdmins.filter((admin) => !members.some((member) => member.userId === admin.userId)).map((admin) => ({
      id: `global:${admin.userId}:${groupId}`, name: admin.name, email: admin.email,
      role: "Group Admin" as const, sites: [], allOrganisations: true, lastActive: "All organisations · owner-managed", status: "Active" as const,
    })),
    ...invitations.map((invite) => ({
      id: invite.id,
      name: invite.name,
      email: invite.email,
      role: invite.role as Role,
      sites: invite.sites ?? [],
      lastActive: "Invitation sent",
      status: "Invited" as const,
    })),
  ];
}

function onlyMapKeys<T extends Record<string, unknown>>(value: T | undefined, siteIds: Set<string>): T | undefined {
  if (!value) return undefined;
  return Object.fromEntries(Object.entries(value).filter(([siteId]) => siteIds.has(siteId))) as T;
}

export function scopeCellarPayload(
  payload: CellarPayload,
  member: CellarMembershipRecord,
  roster: TeamMember[],
): { payload: CellarPayload; allowedSiteIds: string[] } {
  const allSiteIds = payload.data.sites.map((site) => site.id);
  const allowedSiteIds = member.role === "Group Admin"
    ? allSiteIds
    : member.siteIds.filter((siteId) => allSiteIds.includes(siteId));
  const siteSet = new Set(allowedSiteIds);
  const maySeePrices = can(member.role, "view-prices", payload.rolePermissionOverrides);

  const data: CellarState = {
    ...payload.data,
    sites: payload.data.sites.filter((site) => siteSet.has(site.id)),
    suppliers: payload.data.suppliers
      .filter((supplier) => member.role === "Group Admin" || supplier.sites.some((siteId) => siteSet.has(siteId)))
      .map((supplier) => ({ ...supplier, sites: supplier.sites.filter((siteId) => siteSet.has(siteId)), spend: maySeePrices ? supplier.spend : 0 })),
    documents: payload.data.documents
      .filter((document) => siteSet.has(document.siteId))
      .map((document) => maySeePrices ? document : ({
        ...document,
        sourcePhotoId: undefined,
        subtotal: 0,
        vat: 0,
        total: 0,
        lines: document.lines.map((line) => ({ ...line, unitCost: 0, lineTotal: 0 })),
      })),
    products: payload.data.products.map((product) => ({
      ...product,
      cost: maySeePrices ? product.cost : 0,
      stock: onlyMapKeys(product.stock, siteSet) ?? {},
      opening: onlyMapKeys(product.opening, siteSet) ?? {},
      parBySite: onlyMapKeys(product.parBySite, siteSet),
    })),
    cocktailRecipes: payload.data.cocktailRecipes.map((recipe) => ({
      ...recipe,
      premixStockMlBySite: onlyMapKeys(recipe.premixStockMlBySite, siteSet) ?? {},
      batches: recipe.batches.filter((batch) => siteSet.has(batch.siteId)),
      serves: recipe.serves.filter((serve) => siteSet.has(serve.siteId)),
    })),
    counts: payload.data.counts.filter((count) => siteSet.has(count.siteId)).map((count) => { const { audit, ...visible } = count; void audit; return visible; }),
    transfers: payload.data.transfers.filter((transfer) => siteSet.has(transfer.fromSiteId) || siteSet.has(transfer.toSiteId)).map((transfer) => ({
      ...transfer,
      fromSiteName: transfer.fromSiteName ?? payload.data.sites.find((site) => site.id === transfer.fromSiteId)?.name,
      toSiteName: transfer.toSiteName ?? payload.data.sites.find((site) => site.id === transfer.toSiteId)?.name,
    })),
    weeklySales: payload.data.weeklySales
      .filter((record) => siteSet.has(record.siteId))
      .map((record) => maySeePrices ? record : ({ ...record, netSales: 0, catalogueCost: 0 })),
    users: can(member.role, "view-team", payload.rolePermissionOverrides)
      ? roster
        .filter((person) => member.role === "Group Admin" || person.sites.some((siteId) => siteSet.has(siteId)))
        .map((person) => ({ ...person, sites: person.sites.filter((siteId) => siteSet.has(siteId)) }))
      : roster.filter((person) => person.id === member.id),
  };

  const operations: OperationsStore = {
    wastage: payload.operations.wastage.filter((record) => siteSet.has(record.siteId)).map((record) => !maySeePrices && record.recipeWastage ? { ...record, recipeWastage: { ...record.recipeWastage, estimatedCost: 0 } } : record),
    cleaning: payload.operations.cleaning.filter((record) => siteSet.has(record.siteId)),
  };

  return {
    allowedSiteIds,
    payload: {
      ...payload,
      data,
      operations,
    reviewDrafts: payload.reviewDrafts
      .filter((draft) => siteSet.has(draft.document.siteId))
      .map((draft) => maySeePrices ? draft : ({
        ...draft,
        document: {
          ...draft.document,
          sourcePhotoId: undefined,
          subtotal: 0,
          vat: 0,
          total: 0,
          lines: draft.document.lines.map((line) => ({ ...line, unitCost: 0, lineTotal: 0 })),
        },
      })),
    },
  };
}

/** Cleanup runs on authenticated workspace access. Revision CAS prevents stale saves
 * from restoring expired history; no stock, recipes, transfers or paperwork is reversed. */
export async function cleanupCellarRetention(groupId: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = await db.select({ payload: cellarWorkspace.payload, revision: cellarWorkspace.revision }).from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).limit(1);
    if (!rows[0]) return;
    const retained = applyCellarRetention(normaliseCellarPayload(rows[0].payload));
    if (!retained.changed) return;
    const updated = await db.update(cellarWorkspace).set({ payload: retained.payload as unknown as Record<string, unknown>, revision: rows[0].revision + 1, updatedAt: new Date() })
      .where(and(eq(cellarWorkspace.groupId, groupId), eq(cellarWorkspace.revision, rows[0].revision))).returning({ revision: cellarWorkspace.revision });
    if (updated.length) return;
  }
}

export async function readCellarSnapshot(member: CellarMembershipRecord, userId: string): Promise<CellarSnapshot> {
  await cleanupCellarRetention(member.groupId);
  const [rows, roster, userRows] = await Promise.all([
    db.select({ payload: cellarWorkspace.payload, revision: cellarWorkspace.revision })
      .from(cellarWorkspace)
      .where(eq(cellarWorkspace.groupId, member.groupId))
      .limit(1),
    getGroupRoster(member.groupId),
    db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId)).limit(1),
  ]);
  const basePayload = normaliseCellarPayload(rows[0]?.payload);
  const scoped = scopeCellarPayload(basePayload, member, roster);
  return {
    ...scoped.payload,
    groupId: member.groupId,
    revision: rows[0]?.revision ?? 0,
    groupName: member.groupName,
    role: member.role,
    memberName: userRows[0]?.name ?? "Staff member",
    memberEmail: userRows[0]?.email ?? "",
    memberId: member.id,
    allowedSiteIds: scoped.allowedSiteIds,
  };
}

export async function hasPendingCellarJoinRequest(userId: string): Promise<boolean> {
  const rows = await db.select({ id: cellarJoinRequest.id }).from(cellarJoinRequest)
    .innerJoin(cellarInvite, eq(cellarJoinRequest.inviteId, cellarInvite.id))
    .where(and(eq(cellarJoinRequest.userId, userId), isNull(cellarInvite.acceptedAt), gt(cellarInvite.expiresAt, new Date()))).limit(1);
  return rows.length > 0;
}

export async function hasOpenCellarInvitation(email: string): Promise<boolean> {
  const rows = await db.select({ id: cellarInvite.id }).from(cellarInvite)
    .where(and(eq(cellarInvite.email, email.trim().toLowerCase()), isNull(cellarInvite.acceptedAt), gt(cellarInvite.expiresAt, new Date()))).limit(1);
  return rows.length > 0;
}
