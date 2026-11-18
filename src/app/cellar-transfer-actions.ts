"use server";

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { cellarGlobalAdminGrant, cellarMembership, cellarWorkspace } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { can, productUnitLabel, roles, type Role, type StockTransfer } from "@/lib/cellar-data";
import { normaliseCellarPayload, getCellarMembership, type CellarPayload } from "@/lib/cellar-workspace";
import { individualTransferQuantity, transferCaseSize } from "@/lib/cellar-transfer-units";

interface TransferInput {
  requestId: string;
  fromSiteId: string;
  toSiteId: string;
  fromLocation?: string;
  toLocation?: string;
  productId: string;
  quantity: number;
  itemQuantity?: number;
  date: string;
  notes: string;
}

// Lock authorisation and the entire stock book together. Snapshot saves use revision
// compare-and-swap, so an older tab cannot overwrite this committed stock movement.
async function mutateTransfer(groupId: string, apply: (payload: CellarPayload, siteIds: string[], actor: { id: string; name: string }) => StockTransfer) {
  if (!groupId?.trim()) throw Error("Select an organisation.");
  const actor = await requireUser();
  return db.transaction(async (tx) => {
    const grants = await tx.select().from(cellarGlobalAdminGrant).where(and(eq(cellarGlobalAdminGrant.userId, actor.id), isNull(cellarGlobalAdminGrant.revokedAt))).for("update");
    const memberships = await tx.select().from(cellarMembership).where(and(eq(cellarMembership.userId, actor.id), eq(cellarMembership.groupId, groupId))).for("update");
    const member = memberships[0];
    const role = grants.length ? "Group Admin" : member?.role as Role;
    if (!roles.includes(role)) throw Error("Your staff access is no longer active for this organisation.");
    const rows = await tx.select().from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).for("update");
    if (!rows[0]) throw Error("This stock book is no longer available.");
    const payload = normaliseCellarPayload(rows[0].payload);
    if (!can(role, "transfer-stock", payload.rolePermissionOverrides)) throw Error("Your role can’t transfer or receive stock.");
    const siteIds = role === "Group Admin" ? payload.data.sites.map((site) => site.id) : member.siteIds;
    const transfer = apply(payload, siteIds, actor);
    if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 850_000) throw Error("This stock book is too large to save. Contact your administrator.");
    await tx.update(cellarWorkspace).set({ payload: payload as unknown as Record<string, unknown>, revision: rows[0].revision + 1, updatedAt: new Date() }).where(eq(cellarWorkspace.groupId, groupId));
    return transfer;
  });
}

export async function listTransferDestinations(groupId: string) {
  const actor = await requireUser();
  const member = await getCellarMembership(actor.id, groupId);
  if (!member || member.groupId !== groupId) throw Error("No access to this organisation.");
  const rows = await db.select().from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).limit(1);
  const payload = normaliseCellarPayload(rows[0]?.payload);
  if (!can(member.role, "transfer-stock", payload.rolePermissionOverrides)) throw Error("Your role can’t transfer stock.");
  // A names-only address book, not access to other pubs' stock, staff or setup.
  return payload.data.sites.map(({ id, name, town }) => ({ id, name, town }));
}

export async function dispatchCellarTransfer(input: TransferInput, groupId: string) {
  if (!input || typeof input.requestId !== "string" || !/^[a-f0-9-]{36}$/.test(input.requestId)
    || !Number.isFinite(input.quantity) || input.quantity <= 0 || typeof input.date !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date)) || new Date(input.date).toISOString().slice(0, 10) !== input.date
    || typeof input.notes !== "string" || input.notes.length > 2000
    || [input.fromLocation, input.toLocation].some((value) => value !== undefined && (typeof value !== "string" || value.length > 100))) throw Error("Choose valid transfer details.");
  return mutateTransfer(groupId, (payload, siteIds, actor) => {
    if (!siteIds.includes(input.fromSiteId)) throw Error("Dispatch stock only from an assigned pub.");
    if (input.fromSiteId === input.toSiteId) throw Error("Use an internal handover for movements within one pub.");
    const from = payload.data.sites.find((site) => site.id === input.fromSiteId);
    const to = payload.data.sites.find((site) => site.id === input.toSiteId);
    if (!from || !to) throw Error("Choose two pubs in this organisation.");
    const existing = payload.data.transfers.find((transfer) => transfer.id === input.requestId);
    if (existing) {
      if (existing.dispatchedById !== actor.id || existing.productId !== input.productId || existing.quantity !== input.quantity || existing.fromSiteId !== from.id || existing.toSiteId !== to.id) throw Error("This transfer reference has already been used.");
      return existing;
    }
    const product = payload.data.products.find((item) => item.id === input.productId);
    if (!product || product.archived || product.recipeId) throw Error("Choose an active stock product.");
    if (input.itemQuantity !== undefined && individualTransferQuantity(product, input.itemQuantity) !== input.quantity) throw Error("Individual containers must match the stock-unit quantity.");
    const balance = product.stock[from.id] ?? 0;
    if (balance + 1e-9 < input.quantity) throw Error("The sending pub has insufficient stock.");
    const transfer: StockTransfer = {
      id: input.requestId, date: input.date, fromSiteId: from.id, toSiteId: to.id,
      fromSiteName: from.name, toSiteName: to.name,
      fromLocation: input.fromLocation?.trim() || "Pub stock", toLocation: input.toLocation?.trim() || "Pub stock",
      productId: product.id, quantity: input.quantity, unit: productUnitLabel(product),
      ...(input.itemQuantity !== undefined ? { itemQuantity: input.itemQuantity, itemsPerCase: transferCaseSize(product)! } : {}),
      transferredBy: actor.name, dispatchedById: actor.id, dispatchedAt: new Date().toISOString(),
      status: "Pending", notes: input.notes.trim(),
    };
    product.stock[from.id] = Number(Math.max(0, balance - input.quantity).toFixed(10));
    payload.data.transfers.unshift(transfer);
    return transfer;
  });
}

export async function receiveCellarTransfer(groupId: string, transferId: string, decision: "Accepted" | "Rejected") {
  if (decision !== "Accepted" && decision !== "Rejected") throw Error("Choose accept or reject.");
  return mutateTransfer(groupId, (payload, siteIds, actor) => {
    const transfer = payload.data.transfers.find((item) => item.id === transferId);
    if (!transfer || !siteIds.includes(transfer.toSiteId)) throw Error("Only staff assigned to the receiving pub can accept or reject this transfer.");
    if (transfer.status === decision) return transfer; // safe retry, never post stock twice
    if (transfer.status !== "Pending" || transfer.fromSiteId === transfer.toSiteId) throw Error("This transfer is already completed or was recorded before acceptance was introduced.");
    const product = payload.data.products.find((item) => item.id === transfer.productId);
    if (!product || !payload.data.sites.some((site) => site.id === transfer.fromSiteId) || !payload.data.sites.some((site) => site.id === transfer.toSiteId)) throw Error("A transfer pub or product is missing. Contact the Group Admin.");
    const target = decision === "Accepted" ? transfer.toSiteId : transfer.fromSiteId;
    product.stock[target] = Number(((product.stock[target] ?? 0) + transfer.quantity).toFixed(10));
    transfer.status = decision;
    transfer.receivedBy = actor.name; transfer.receivedById = actor.id; transfer.receivedAt = new Date().toISOString();
    return transfer;
  });
}

export async function listPendingCellarTransfers(groupId: string) {
  const actor = await requireUser();
  const member = await getCellarMembership(actor.id, groupId);
  if (!member || member.groupId !== groupId) throw Error("No access to this organisation.");
  const rows = await db.select().from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).limit(1);
  const payload = normaliseCellarPayload(rows[0]?.payload);
  const ids = member.role === "Group Admin" ? payload.data.sites.map((site) => site.id) : member.siteIds;
  return payload.data.transfers.filter((transfer) => transfer.status === "Pending" && (ids.includes(transfer.fromSiteId) || ids.includes(transfer.toSiteId))).map((transfer) => ({
    ...transfer,
    fromSiteName: transfer.fromSiteName ?? payload.data.sites.find((site) => site.id === transfer.fromSiteId)?.name ?? "Removed pub",
    toSiteName: transfer.toSiteName ?? payload.data.sites.find((site) => site.id === transfer.toSiteId)?.name ?? "Removed pub",
    productName: payload.data.products.find((product) => product.id === transfer.productId)?.name ?? "Removed product",
    canReceive: ids.includes(transfer.toSiteId) && can(member.role, "transfer-stock", payload.rolePermissionOverrides),
  }));
}
