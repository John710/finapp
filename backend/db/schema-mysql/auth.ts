/* FinApp - auth tables: users and their tokens/invites (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { mysqlTable, foreignKey, unique, int, varchar, text, index, boolean, uniqueIndex, bigint, primaryKey, datetime } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

export const users = mysqlTable("users", {
	id: int().autoincrement().primaryKey(),
	login: varchar({ length: 50 }).notNull(),
	passwordHash: varchar("password_hash", { length: 255 }).notNull(),
	language: varchar({ length: 10 }).default('ru').notNull(),
	baseCurrency: varchar("base_currency", { length: 10 }).default('USD').notNull(),
	coingeckoApiKey: varchar("coingecko_api_key", { length: 255 }),
	createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	vapidPublicKey: text("vapid_public_key"),
	vapidPrivateKey: text("vapid_private_key"),
	vapidSubject: varchar("vapid_subject", { length: 255 }),
	shoutrrrUrl: text("shoutrrr_url"),
	avatar: text(),
	totpSecret: text("totp_secret"),
	totpEnabled: boolean("totp_enabled").default(false).notNull(),
	role: varchar({ length: 10 }).default('user').notNull(),
	totpFailedAttempts: int("totp_failed_attempts").default(0).notNull(),
	totpLockedUntil: datetime("totp_locked_until", { mode: "string" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	totpLastStep: bigint("totp_last_step", { mode: "number" }),
}, (table) => [
	unique("users_login_key").on(table.login),
]);

export const refreshTokens = mysqlTable("refresh_tokens", {
	id: int().autoincrement().primaryKey(),
	userId: int("user_id").notNull(),
	tokenHash: varchar("token_hash", { length: 255 }).notNull(),
	expiresAt: datetime("expires_at", { mode: "string" }).notNull(),
	createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	consumedAt: datetime("consumed_at", { mode: "string" }),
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

export const apiTokens = mysqlTable("api_tokens", {
	id: int().autoincrement().primaryKey(),
	userId: int("user_id").notNull(),
	name: varchar({ length: 100 }).notNull(),
	tokenHash: varchar("token_hash", { length: 64 }).notNull(),
	createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	lastUsedAt: datetime("last_used_at", { mode: "string" }),
}, (table) => [
	index("api_tokens_user_id_idx").on(table.userId),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "api_tokens_user_id_fkey"
		}).onDelete("cascade"),
	unique("api_tokens_token_hash_key").on(table.tokenHash),
]);

export const invites = mysqlTable("invites", {
	id: int().autoincrement().primaryKey(),
	code: varchar({ length: 64 }).notNull(),
	role: varchar({ length: 16 }).default('user').notNull(),
	createdBy: int("created_by"),
	createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
	expiresAt: datetime("expires_at", { mode: "string" }),
	usedAt: datetime("used_at", { mode: "string" }),
	usedBy: int("used_by"),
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
