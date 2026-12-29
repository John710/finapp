/* FinApp - auth tables: users and their tokens/invites (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    language: text().default("ru").notNull(),
    baseCurrency: text("base_currency").default("USD").notNull(),
    coingeckoApiKey: text("coingecko_api_key"),
    // better-auth user fields (username plugin + twoFactor). The legacy
    // login/password_hash/totp_* columns were dropped by migration 0002.
    // createdAt/updatedAt are epoch-second timestamps because the
    // better-auth adapter writes Date objects.
    name: text().default("").notNull(),
    email: text().default("").notNull(),
    emailVerified: integer("email_verified", { mode: "boolean" }).default(false).notNull(),
    image: text(),
    username: text(),
    displayUsername: text("display_username"),
    twoFactorEnabled: integer("two_factor_enabled", { mode: "boolean" }).default(false),
    createdAt: integer("created_at", { mode: "timestamp" }).default(sql`(unixepoch())`).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(unixepoch())`).notNull(),
    vapidPublicKey: text("vapid_public_key"),
    vapidPrivateKey: text("vapid_private_key"),
    vapidSubject: text("vapid_subject"),
    shoutrrrUrl: text("shoutrrr_url"),
    notificationPrefs: text("notification_prefs"),
    avatar: text(),
    /** The one-time "initial-admin" marker: the unique index admits a single first administrator ever (the HomeHub pattern). */
    bootstrapKey: text("bootstrap_key"),
    role: text().default("user").notNull(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_username_unique").on(table.username),
    uniqueIndex("users_bootstrap_unique").on(table.bootstrapKey),
  ],
);

export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    name: text().notNull(),
    tokenHash: text("token_hash").notNull(),
    last4: text("last4"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    lastUsedAt: text("last_used_at"),
  },
  (table) => [
    index("api_tokens_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "api_tokens_user_id_fkey",
    }).onDelete("cascade"),
    unique("api_tokens_token_hash_key").on(table.tokenHash),
  ],
);

export const invites = sqliteTable(
  "invites",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    code: text().notNull(),
    email: text("email"),
    role: text().default("user").notNull(),
    createdBy: integer("created_by"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    expiresAt: text("expires_at"),
    usedAt: text("used_at"),
    usedBy: integer("used_by"),
    reservationToken: text("reservation_token"),
    reservedUntil: text("reserved_until"),
  },
  (table) => [
    index("invites_code_idx").on(table.code),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: "invites_created_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.usedBy],
      foreignColumns: [users.id],
      name: "invites_used_by_fkey",
    }).onDelete("set null"),
    unique("invites_code_key").on(table.code),
  ],
);

/* ── better-auth core tables (models: session, account, verification) plus
   the twoFactor plugin's table. Timestamps are epoch-second integers: the
   adapter writes and reads Date objects. Ids stay autoincrement integers —
   the app's foreign keys are integers, and better-auth is told to let the
   database generate them (advanced.database.generateId: "serial"). */

export const session = sqliteTable(
  "session",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    token: text().notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: integer("user_id").notNull(),
  },
  (table) => [
    index("session_user_id_idx").on(table.userId),
    uniqueIndex("session_token_unique").on(table.token),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "session_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const account = sqliteTable(
  "account",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: integer("user_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp" }),
    scope: text(),
    password: text(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    index("account_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "account_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }),
    updatedAt: integer("updated_at", { mode: "timestamp" }),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = sqliteTable(
  "two_factor",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    secret: text().notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: integer("user_id").notNull(),
    verified: integer("verified", { mode: "boolean" }).default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: integer("locked_until", { mode: "timestamp" }),
  },
  (table) => [
    index("two_factor_secret_idx").on(table.secret),
    index("two_factor_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "two_factor_user_id_fkey",
    }).onDelete("cascade"),
  ],
);
