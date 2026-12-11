/* FinApp - auth tables: users and their tokens/invites (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: serial().primaryKey().notNull(),
    login: varchar({ length: 50 }).default("").notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).default("").notNull(),
    language: varchar({ length: 10 }).default("ru").notNull(),
    baseCurrency: varchar("base_currency", { length: 10 }).default("USD").notNull(),
    coingeckoApiKey: varchar("coingecko_api_key", { length: 255 }),
    // better-auth user fields (username plugin + twoFactor): name/email are
    // backfilled from login by migration 0001; the login column itself stays
    // until the legacy drop (stage B6). createdAt/updatedAt are Date-mode
    // timestamps because the better-auth adapter writes Date objects.
    name: text().default("").notNull(),
    email: varchar({ length: 191 }).default("").notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    image: text(),
    username: varchar({ length: 64 }),
    displayUsername: text("display_username"),
    twoFactorEnabled: boolean("two_factor_enabled").default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    vapidPublicKey: text("vapid_public_key"),
    vapidPrivateKey: text("vapid_private_key"),
    vapidSubject: varchar("vapid_subject", { length: 255 }),
    shoutrrrUrl: text("shoutrrr_url"),
    avatar: text(),
    totpSecret: text("totp_secret"),
    totpEnabled: boolean("totp_enabled").default(false).notNull(),
    role: varchar({ length: 10 }).default("user").notNull(),
    totpFailedAttempts: integer("totp_failed_attempts").default(0).notNull(),
    totpLockedUntil: timestamp("totp_locked_until", { mode: "string" }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
  },
  (table) => [
    unique("users_login_key").on(table.login),
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_username_unique").on(table.username),
  ],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    tokenHash: varchar("token_hash", { length: 255 }).notNull(),
    expiresAt: timestamp("expires_at", { mode: "string" }).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    consumedAt: timestamp("consumed_at", { mode: "string" }),
  },
  (table) => [
    index("refresh_tokens_expires_at_idx").on(table.expiresAt),
    index("refresh_tokens_user_id_idx").on(table.userId),
    uniqueIndex("refresh_tokens_user_id_token_hash_unique_index").on(table.userId, table.tokenHash),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "refresh_tokens_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const apiTokens = pgTable(
  "api_tokens",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    name: varchar({ length: 100 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { mode: "string" }),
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

export const invites = pgTable(
  "invites",
  {
    id: serial().primaryKey().notNull(),
    code: varchar({ length: 64 }).notNull(),
    role: varchar({ length: 16 }).default("user").notNull(),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { mode: "string" }),
    usedAt: timestamp("used_at", { mode: "string" }),
    usedBy: integer("used_by"),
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
   the twoFactor plugin's table. Timestamps are Date-mode: the adapter
   writes and reads Date objects. Ids stay serial (numeric) — the app's
   foreign keys are integers, and better-auth is told to let the database
   generate them (advanced.database.generateId: "serial"). */

export const session = pgTable(
  "session",
  {
    id: serial().primaryKey().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    token: varchar({ length: 255 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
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

export const account = pgTable(
  "account",
  {
    id: serial().primaryKey().notNull(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: integer("user_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text(),
    password: text(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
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

export const verification = pgTable(
  "verification",
  {
    id: serial().primaryKey().notNull(),
    identifier: varchar({ length: 255 }).notNull(),
    value: text().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const twoFactor = pgTable(
  "two_factor",
  {
    id: serial().primaryKey().notNull(),
    secret: text().notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: integer("user_id").notNull(),
    verified: boolean().default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: timestamp("locked_until"),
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
