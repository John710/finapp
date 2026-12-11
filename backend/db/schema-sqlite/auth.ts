/* FinApp - auth tables: users and their tokens/invites (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sqliteTable, foreignKey, unique, integer, text, index, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const users = sqliteTable("users", {
	id: integer().primaryKey({ autoIncrement: true }),
	login: text().notNull(),
	passwordHash: text("password_hash").notNull(),
	language: text().default('ru').notNull(),
	baseCurrency: text("base_currency").default('USD').notNull(),
	coingeckoApiKey: text("coingecko_api_key"),
	createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
	vapidPublicKey: text("vapid_public_key"),
	vapidPrivateKey: text("vapid_private_key"),
	vapidSubject: text("vapid_subject"),
	shoutrrrUrl: text("shoutrrr_url"),
	avatar: text(),
	totpSecret: text("totp_secret"),
	totpEnabled: integer("totp_enabled", { mode: "boolean" }).default(false).notNull(),
	role: text().default('user').notNull(),
	totpFailedAttempts: integer("totp_failed_attempts").default(0).notNull(),
	totpLockedUntil: text("totp_locked_until"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	totpLastStep: integer("totp_last_step", { mode: "number" }),
}, (table) => [
	unique("users_login_key").on(table.login),
]);

export const refreshTokens = sqliteTable("refresh_tokens", {
	id: integer().primaryKey({ autoIncrement: true }),
	userId: integer("user_id").notNull(),
	tokenHash: text("token_hash").notNull(),
	expiresAt: text("expires_at").notNull(),
	createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
	consumedAt: text("consumed_at"),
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

export const apiTokens = sqliteTable("api_tokens", {
	id: integer().primaryKey({ autoIncrement: true }),
	userId: integer("user_id").notNull(),
	name: text().notNull(),
	tokenHash: text("token_hash").notNull(),
	createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
	lastUsedAt: text("last_used_at"),
}, (table) => [
	index("api_tokens_user_id_idx").on(table.userId),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "api_tokens_user_id_fkey"
		}).onDelete("cascade"),
	unique("api_tokens_token_hash_key").on(table.tokenHash),
]);

export const invites = sqliteTable("invites", {
	id: integer().primaryKey({ autoIncrement: true }),
	code: text().notNull(),
	role: text().default('user').notNull(),
	createdBy: integer("created_by"),
	createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
	expiresAt: text("expires_at"),
	usedAt: text("used_at"),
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
