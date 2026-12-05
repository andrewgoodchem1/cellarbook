import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { cellarGlobalAdminGrant, cellarMembership, user } from "@/db/schema";

type AccessDatabase = Pick<typeof db, "select">;

export async function hasGlobalAdminAccess(userId: string, connection: AccessDatabase = db): Promise<boolean> {
  const grants = await connection.select({ id: cellarGlobalAdminGrant.id }).from(cellarGlobalAdminGrant)
    .where(and(eq(cellarGlobalAdminGrant.userId, userId), isNull(cellarGlobalAdminGrant.revokedAt))).limit(1);
  return grants.length > 0;
}

// Only call after verifying the configured platform owner. Never send this
// cross-customer account directory to ordinary Group Admins or granted admins.
export async function globalAdminCandidates() {
  const [admins, grants] = await Promise.all([
    db.select({ id: user.id, name: user.name, email: user.email }).from(cellarMembership)
      .innerJoin(user, eq(cellarMembership.userId, user.id)).where(eq(cellarMembership.role, "Group Admin")),
    db.select({ id: user.id, name: user.name, email: user.email }).from(cellarGlobalAdminGrant)
      .innerJoin(user, eq(cellarGlobalAdminGrant.userId, user.id)).where(isNull(cellarGlobalAdminGrant.revokedAt)),
  ]);
  const enabled = new Set(grants.map((account) => account.id));
  return [...new Map([...admins, ...grants].map((account) => [account.id, account])).values()]
    .map((account) => ({ ...account, enabled: enabled.has(account.id) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
}
