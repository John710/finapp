/* FinApp - auth tables: users and their tokens/invites (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  datetime,
  foreignKey,
  index,
  int,
  mediumtext,
  mysqlTable,
  text,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable(
  "users",
  {
    id: int().autoincrement().primaryKey(),
    language: varchar({ length: 10 }).default("ru").notNull(),
    baseCurrency: varchar("base_currency", { length: 10 }).default("USD").notNull(),
    coingeckoApiKey: varchar("coingecko_api_key", { length: 255 }),
    // better-auth user fields (username plugin + twoFactor). The legacy
    // login/password_hash/totp_* columns were dropped by migration 0002.
    // createdAt/updatedAt are Date-mode datetimes because the better-auth
    // adapter writes Date objects.
    name: text().default("").notNull(),
    email: varchar({ length: 191 }).default("").notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text(),
    username: varchar({ length: 64 }),
    displayUsername: text("display_username"),
    twoFactorEnabled: boolean("two_factor_enabled").default(false),
    createdAt: datetime("created_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    vapidPublicKey: text("vapid_public_key"),
    vapidPrivateKey: text("vapid_private_key"),
    vapidSubject: varchar("vapid_subject", { length: 255 }),
    shoutrrrUrl: text("shoutrrr_url"),
    notificationPrefs: text("notification_prefs"),
    // mediumtext: the API accepts avatar data URLs up to 700k characters, past text's 64 KiB.
    avatar: mediumtext(),
    /** The one-time "initial-admin" marker: the unique index admits a single first administrator ever (the HomeHub pattern). */
    bootstrapKey: varchar("bootstrap_key", { length: 64 }),
    role: varchar({ length: 10 }).default("user").notNull(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_username_unique").on(table.username),
    uniqueIndex("users_bootstrap_unique").on(table.bootstrapKey),
  ],
);

export const apiTokens = mysqlTable(
  "api_tokens",
  {
    id: int().autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    name: varchar({ length: 100 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    last4: varchar("last4", { length: 4 }),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    lastUsedAt: datetime("last_used_at", { mode: "string" }),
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

export const invites = mysqlTable(
  "invites",
  {
    id: int().autoincrement().primaryKey(),
    code: varchar({ length: 64 }).notNull(),
    email: varchar("email", { length: 254 }),
    role: varchar({ length: 16 }).default("user").notNull(),
    createdBy: int("created_by"),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    expiresAt: datetime("expires_at", { mode: "string" }),
    usedAt: datetime("used_at", { mode: "string" }),
    usedBy: int("used_by"),
    reservationToken: varchar("reservation_token", { length: 64 }),
    reservedUntil: datetime("reserved_until", { mode: "string" }),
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
   the twoFactor plugin's table. Timestamps are Date-mode datetimes: the
   adapter writes and reads Date objects. Ids stay autoincrement integers —
   the app's foreign keys are integers, and better-auth is told to let the
   database generate them (advanced.database.generateId: "serial"). */

export const session = mysqlTable(
  "session",
  {
    id: int().autoincrement().primaryKey(),
    expiresAt: datetime("expires_at", { mode: "date" }).notNull(),
    token: varchar({ length: 255 }).notNull(),
    createdAt: datetime("created_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: int("user_id").notNull(),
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

export const account = mysqlTable(
  "account",
  {
    id: int().autoincrement().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: int("user_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: datetime("access_token_expires_at", { mode: "date" }),
    refreshTokenExpiresAt: datetime("refresh_token_expires_at", { mode: "date" }),
    scope: text(),
    password: text(),
    createdAt: datetime("created_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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

export const verification = mysqlTable(
  "verification",
  {
    id: int().autoincrement().primaryKey(),
    identifier: varchar({ length: 255 }).notNull(),
    value: text().notNull(),
    expiresAt: datetime("expires_at", { mode: "date" }).notNull(),
    createdAt: datetime("created_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at", { mode: "date" }).default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = mysqlTable(
  "two_factor",
  {
    id: int().autoincrement().primaryKey(),
    // varchar, not text: MySQL indexes on TEXT need a prefix length.
    secret: varchar({ length: 255 }).notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: int("user_id").notNull(),
    verified: boolean("verified").default(true),
    failedVerificationCount: int("failed_verification_count").default(0),
    lockedUntil: datetime("locked_until", { mode: "date" }),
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
