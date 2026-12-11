/* FinApp - recurring rules, exceptions, history and feed tokens (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { accounts, categories } from "./accounts.ts";
import { users } from "./auth.ts";

export const recurringRules = pgTable(
  "recurring_rules",
  {
    id: serial().primaryKey().notNull(),
    accountId: integer("account_id").notNull(),
    categoryId: integer("category_id"),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    type: varchar({ length: 10 }).notNull(),
    frequency: varchar({ length: 20 }).notNull(),
    nextDate: date("next_date").notNull(),
    note: text(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    userId: integer("user_id").notNull(),
    intervalValue: integer("interval_value").default(1).notNull(),
    intervalUnit: varchar("interval_unit", { length: 10 }).default("month").notNull(),
    billingAnchorDay: integer("billing_anchor_day"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    cancellationDate: date("cancellation_date"),
    autoRenew: boolean("auto_renew").default(true).notNull(),
    paymentLimit: integer("payment_limit"),
    occurrencesPaid: integer("occurrences_paid").default(0).notNull(),
    lastRunDate: date("last_run_date"),
    notifyDaysBefore: integer("notify_days_before").default(0),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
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

export const recurringExceptions = pgTable(
  "recurring_exceptions",
  {
    id: serial().primaryKey().notNull(),
    ruleId: integer("rule_id").notNull(),
    occurrenceDate: date("occurrence_date").notNull(),
    kind: varchar({ length: 10 }).notNull(),
    note: text(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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

export const recurringHistory = pgTable(
  "recurring_history",
  {
    id: serial().primaryKey().notNull(),
    ruleId: integer("rule_id").notNull(),
    userId: integer("user_id").notNull(),
    eventType: varchar("event_type", { length: 20 }).notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    effectiveDate: date("effective_date"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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

export const recurringFeedTokens = pgTable(
  "recurring_feed_tokens",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    name: varchar({ length: 100 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    lastUsedAt: timestamp("last_used_at", { mode: "string" }),
    revokedAt: timestamp("revoked_at", { mode: "string" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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
