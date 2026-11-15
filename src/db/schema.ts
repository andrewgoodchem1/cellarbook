/**
 * The app's database schema.
 *
 * ADD YOUR TABLES AT THE BOTTOM. The four tables above the marker belong to the
 * authentication library: it reads and writes them itself, their column names are
 * part of its contract, and renaming or "tidying" one breaks sign-in in a way that
 * type-checks perfectly and only fails at runtime. Leave them exactly as they are.
 *
 * Anything that belongs to a person gets a `userId` column referencing
 * `user.id` with `onDelete: "cascade"`. That single choice is what makes "delete
 * my account" actually delete someone's data instead of orphaning it — which is
 * a legal obligation, not a nicety.
 *
 * After any change here run `npm run db:push` once to apply it.
 */
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ─── Authentication (managed by the auth library — do not modify) ─────────────

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_email_idx").on(t.email)],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("session_token_idx").on(t.token),
    index("session_user_idx").on(t.userId),
  ],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    idToken: text("id_token"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const cellarGroup = pgTable("cellar_group", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdBy: text("created_by").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const cellarMembership = pgTable(
  "cellar_membership",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull().references(() => cellarGroup.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    siteIds: jsonb("site_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cellar_membership_group_user_idx").on(t.groupId, t.userId),
    index("cellar_membership_user_idx").on(t.userId),
    index("cellar_membership_group_idx").on(t.groupId),
  ],
);

export const cellarInvite = pgTable(
  "cellar_invite",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id").notNull().references(() => cellarGroup.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull(),
    role: text("role").notNull(),
    siteIds: jsonb("site_ids").$type<string[]>().notNull().default([]),
    tokenHash: text("token_hash").notNull(),
    invitedBy: text("invited_by").notNull().references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    acceptedAt: timestamp("accepted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cellar_invite_token_idx").on(t.tokenHash),
    index("cellar_invite_group_email_idx").on(t.groupId, t.email),
  ],
);

export const cellarWorkspace = pgTable("cellar_workspace", {
  groupId: text("group_id").primaryKey().references(() => cellarGroup.id, { onDelete: "cascade" }),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ─── Your tables go below this line ───────────────────────────────────────────
//
// Example — delete it once you have real tables of your own:
//
// export const note = pgTable(
//   "note",
//   {
//     id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
//     userId: text("user_id")
//       .notNull()
//       .references(() => user.id, { onDelete: "cascade" }),
//     title: text("title").notNull(),
//     body: text("body").notNull().default(""),
//     createdAt: timestamp("created_at").notNull().defaultNow(),
//   },
//   // Index the column you filter by. Every query for a user's own rows filters
//   // on user_id, and without this each one is a full table scan.
//   (t) => [index("note_user_idx").on(t.userId)],
// );

export const cellarJoinRequest = pgTable("cellar_join_request", {
  id: text("id").primaryKey(),
  inviteId: text("invite_id").notNull().references(() => cellarInvite.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("cellar_join_request_invite_user_idx").on(t.inviteId, t.userId)]);

// Each enable creates a new audit row; revocation never deletes grant history.
export const cellarGlobalAdminGrant = pgTable("cellar_global_admin_grant", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  grantedBy: text("granted_by").notNull().references(() => user.id),
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  revokedBy: text("revoked_by").references(() => user.id),
  revokedAt: timestamp("revoked_at"),
}, (t) => [
  uniqueIndex("cellar_global_admin_active_user_idx").on(t.userId).where(sql`${t.revokedAt} is null`),
  check("cellar_global_admin_grant_check", sql`(${t.revokedAt} is null) = (${t.revokedBy} is null)`),
]);
