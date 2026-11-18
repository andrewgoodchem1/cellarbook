"use server";

import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { cellarGlobalAdminGrant, cellarMembership, cellarWorkspace } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { normaliseCellarPayload } from "@/lib/cellar-workspace";
import { previewClassifications } from "@/lib/cellar-classification-import";

async function review(groupId: string, csv: string, expected?: { revision: number; digest: string }) {
  const actor = await requireUser();
  if (!groupId?.trim()) throw Error("Select an organisation.");
  return db.transaction(async tx => {
    const grants = await tx.select().from(cellarGlobalAdminGrant).where(and(eq(cellarGlobalAdminGrant.userId, actor.id), isNull(cellarGlobalAdminGrant.revokedAt))).for("update");
    const members = await tx.select().from(cellarMembership).where(and(eq(cellarMembership.groupId, groupId), eq(cellarMembership.userId, actor.id))).for("update");
    if (!grants.length && !members.some(member => member.role === "Group Admin")) throw Error("Only a Group Admin can apply catalogue classifications.");
    const rows = await tx.select().from(cellarWorkspace).where(eq(cellarWorkspace.groupId, groupId)).for("update");
    if (!rows[0]) throw Error("Open this organisation’s catalogue first.");
    const payload = normaliseCellarPayload(rows[0].payload);
    const preview = previewClassifications(csv, payload.data.products, payload.data.suppliers);
    const digest = createHash("sha256").update(JSON.stringify([groupId, rows[0].revision, preview])).digest("hex");
    if (!expected) return { ...preview, revision: rows[0].revision, digest, applied: false };
    if (expected.revision !== rows[0].revision || expected.digest !== digest) throw Error("The catalogue changed after preview. Preview the file again before applying.");
    if (preview.issues.length) throw Error("Resolve all unmatched or ambiguous rows before applying. Nothing was changed.");
    if (!preview.changes.length) return { ...preview, revision: rows[0].revision, digest, applied: true };
    const changes = new Map(preview.changes.map(change => [change.id, change]));
    // Deliberately copy only classification fields, never imported prices or quantities.
    payload.data.products = payload.data.products.map(product => {
      const change = changes.get(product.id);
      return change ? { ...product, category: change.category, spiritType: change.spiritType } : product;
    });
    if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 850_000) throw Error("The stock book is too large to save safely. Nothing was changed.");
    await tx.update(cellarWorkspace).set({ payload: payload as unknown as Record<string, unknown>, revision: rows[0].revision + 1, updatedAt: new Date() }).where(eq(cellarWorkspace.groupId, groupId));
    return { ...preview, revision: rows[0].revision + 1, digest, applied: true };
  });
}
export async function previewCatalogueClassifications(groupId: string, csv: string) { return review(groupId, csv); }
export async function applyCatalogueClassifications(groupId: string, csv: string, expected: { revision: number; digest: string }) {
  if (!expected || typeof expected.digest !== "string" || !Number.isInteger(expected.revision)) throw Error("Preview the CSV before applying.");
  return review(groupId, csv, expected);
}
