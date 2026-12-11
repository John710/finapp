/* FinApp - auth tables: users and their tokens/invites (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { pgTable, foreignKey, unique, serial, varchar, text, integer, timestamp, index, boolean, uniqueIndex, bigint, primaryKey } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
	id: serial().primaryKey().notNull(),
	login: varchar({ length: 50 }).notNull(),
	passwordHash: varchar("password_hash", { length: 255 }).notNull(),
	language: varchar({ length: 10 }).default('ru').notNull(),
	baseCurrency: varchar("base_currency", { length: 10 }).default('USD').notNull(),
	coingeckoApiKey: varchar("coingecko_api_key", { length: 255 }),
	createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
	vapidPublicKey: text("vapid_public_key"),
	vapidPrivateKey: text("vapid_private_key"),
	vapidSubject: varchar("vapid_subject", { length: 255 }),
	shoutrrrUrl: text("shoutrrr_url"),
	avatar: text(),
	totpSecret: text("totp_secret"),
	totpEnabled: boolean("totp_enabled").default(false).notNull(),
	role: varchar({ length: 10 }).default('user').notNull(),
	totpFailedAttempts: integer("totp_failed_attempts").default(0).notNull(),
	totpLockedUntil: timestamp("totp_locked_until", { mode: 'string' }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	totpLastStep: bigint("totp_last_step", { mode: "number" }),
}, (table) => [
	unique("users_login_key").on(table.login),
]);

export const refreshTokens = pgTable("refresh_tokens", {
	id: serial().primaryKey().notNull(),
	userId: integer("user_id").notNull(),
	tokenHash: varchar("token_hash", { length: 255 }).notNull(),
	expiresAt: timestamp("expires_at", { mode: 'string' }).notNull(),
	createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
	consumedAt: timestamp("consumed_at", { mode: 'string' }),
}, (table) => [
	index("refresh_tokens_expires_at_idx").on(table.expiresAt),
	index("refresh_tokens_user_id_idx").on(table.userId),
	uniqueIndex("refresh_tokens_user_id_token_hash_unique_index").on(table.userId, table.tokenHash),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "refresh_tokens_user_id_fkey"
		}).onDelete("cascade"),
]);

export const apiTokens = pgTable("api_tokens", {
	id: serial().primaryKey().notNull(),
	userId: integer("user_id").notNull(),
	name: varchar({ length: 100 }).notNull(),
	tokenHash: varchar("token_hash", { length: 64 }).notNull(),
	createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
	lastUsedAt: timestamp("last_used_at", { mode: 'string' }),
}, (table) => [
	index("api_tokens_user_id_idx").on(table.userId),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "api_tokens_user_id_fkey"
		}).onDelete("cascade"),
	unique("api_tokens_token_hash_key").on(table.tokenHash),
]);

export const invites = pgTable("invites", {
	id: serial().primaryKey().notNull(),
	code: varchar({ length: 64 }).notNull(),
	role: varchar({ length: 16 }).default('user').notNull(),
	createdBy: integer("created_by"),
	createdAt: timestamp("created_at", { mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { mode: 'string' }),
	usedAt: timestamp("used_at", { mode: 'string' }),
	usedBy: integer("used_by"),
}, (table) => [
	index("invites_code_idx").on(table.code),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "invites_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.usedBy],
			foreignColumns: [users.id],
			name: "invites_used_by_fkey"
		}).onDelete("set null"),
	unique("invites_code_key").on(table.code),
]);
