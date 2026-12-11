/* FinApp - recurring rules, exceptions, history and feed tokens (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { accounts, categories } from "./accounts.ts";
import { users } from "./auth.ts";

export const recurringRules = sqliteTable(
  "recurring_rules",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull(),
    categoryId: integer("category_id"),
    amount: text().notNull(),
    currency: text().default("USD").notNull(),
    type: text().notNull(),
    frequency: text().notNull(),
    nextDate: text("next_date").notNull(),
    note: text(),
    isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: integer("user_id").notNull(),
    intervalValue: integer("interval_value").default(1).notNull(),
    intervalUnit: text("interval_unit").default("month").notNull(),
    billingAnchorDay: integer("billing_anchor_day"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    cancellationDate: text("cancellation_date"),
    autoRenew: integer("auto_renew", { mode: "boolean" }).default(true).notNull(),
    paymentLimit: integer("payment_limit"),
    occurrencesPaid: integer("occurrences_paid").default(0).notNull(),
    lastRunDate: text("last_run_date"),
    notifyDaysBefore: integer("notify_days_before").default(0),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("recurring_rules_account_id_idx").on(table.accountId),
    index("recurring_rules_user_id_idx").on(table.userId),
    index("recurring_rules_user_id_is_active_next_date_idx").on(
      table.userId,
      table.isActive,
      table.nextDate,
    ),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "recurring_rules_account_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [categories.id],
      name: "recurring_rules_category_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "recurring_rules_user_id_fkey",
    }).onDelete("cascade"),
    check(
      "recurring_rules_billing_anchor_day_check",
      sql`(billing_anchor_day >= 1) AND (billing_anchor_day <= 31)`,
    ),
    check(
      "recurring_rules_interval_unit_check",
      sql`interval_unit IN ('day', 'week', 'month', 'year')`,
    ),
    check(
      "recurring_rules_interval_value_check",
      sql`(interval_value >= 1) AND (interval_value <= 100)`,
    ),
    check(
      "recurring_rules_notify_days_before_check",
      sql`(notify_days_before >= 0) AND (notify_days_before <= 90)`,
    ),
    check("recurring_rules_payment_limit_check", sql`payment_limit > 0`),
    check("recurring_rules_type_check", sql`type IN ('income', 'expense')`),
  ],
);

export const recurringExceptions = sqliteTable(
  "recurring_exceptions",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    ruleId: integer("rule_id").notNull(),
    occurrenceDate: text("occurrence_date").notNull(),
    kind: text().notNull(),
    note: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    uniqueIndex("recurring_exceptions_rule_id_occurrence_date_unique_index").on(
      table.ruleId,
      table.occurrenceDate,
    ),
    foreignKey({
      columns: [table.ruleId],
      foreignColumns: [recurringRules.id],
      name: "recurring_exceptions_rule_id_fkey",
    }).onDelete("cascade"),
    check("recurring_exceptions_kind_check", sql`(kind) = 'skipped'`),
  ],
);

export const recurringHistory = sqliteTable(
  "recurring_history",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    ruleId: integer("rule_id").notNull(),
    userId: integer("user_id").notNull(),
    eventType: text("event_type").notNull(),
    oldValue: text("old_value", { mode: "json" }),
    newValue: text("new_value", { mode: "json" }),
    effectiveDate: text("effective_date"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("recurring_history_rule_id_created_at_idx").on(table.ruleId, table.createdAt),
    foreignKey({
      columns: [table.ruleId],
      foreignColumns: [recurringRules.id],
      name: "recurring_history_rule_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "recurring_history_user_id_fkey",
    }).onDelete("cascade"),
    check(
      "recurring_history_event_type_check",
      sql`event_type IN ('created', 'price_changed', 'schedule_changed', 'currency_changed', 'paused', 'resumed', 'ended', 'skipped', 'paid')`,
    ),
  ],
);

export const recurringFeedTokens = sqliteTable(
  "recurring_feed_tokens",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    name: text().notNull(),
    tokenHash: text("token_hash").notNull(),
    lastUsedAt: text("last_used_at"),
    revokedAt: text("revoked_at"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("recurring_feed_tokens_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "recurring_feed_tokens_user_id_fkey",
    }).onDelete("cascade"),
    unique("recurring_feed_tokens_token_hash_key").on(table.tokenHash),
  ],
);
