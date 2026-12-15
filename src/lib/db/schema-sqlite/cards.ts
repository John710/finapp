/* FinApp - credit card terms and bank statement snapshots (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const cardTerms = sqliteTable(
  "card_terms",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull(),
    userId: integer("user_id").notNull(),
    creditLimit: text("credit_limit").notNull(),
    graceDays: integer("grace_days").default(0).notNull(),
    statementDay: integer("statement_day"),
    paymentDay: integer("payment_day"),
    minPaymentPercent: text("min_payment_percent"),
    minPaymentFloor: text("min_payment_floor"),
    purchaseRateBps: integer("purchase_rate_bps"),
    cashRateBps: integer("cash_rate_bps"),
    dayCount: text("day_count").default("actual365").notNull(),
    rounding: text().default("half_up").notNull(),
    paymentPriority: text("payment_priority").default("fees_interest_principal").notNull(),
    note: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("card_terms_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "card_terms_account_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "card_terms_user_id_fkey",
    }).onDelete("cascade"),
    unique("card_terms_account_id_key").on(table.accountId),
    check("card_terms_credit_limit_check", sql`credit_limit >= 0`),
    check("card_terms_grace_days_check", sql`grace_days BETWEEN 0 AND 365`),
    check(
      "card_terms_statement_day_check",
      sql`statement_day IS NULL OR statement_day BETWEEN 1 AND 28`,
    ),
    check("card_terms_payment_day_check", sql`payment_day IS NULL OR payment_day BETWEEN 1 AND 28`),
    check(
      "card_terms_min_payment_percent_check",
      sql`min_payment_percent IS NULL OR min_payment_percent BETWEEN 0 AND 100`,
    ),
    check(
      "card_terms_min_payment_floor_check",
      sql`min_payment_floor IS NULL OR min_payment_floor >= 0`,
    ),
    check(
      "card_terms_purchase_rate_check",
      sql`purchase_rate_bps IS NULL OR purchase_rate_bps >= 0`,
    ),
    check("card_terms_cash_rate_check", sql`cash_rate_bps IS NULL OR cash_rate_bps >= 0`),
    check("card_terms_day_count_check", sql`day_count IN ('actual365', 'actualActual')`),
    check("card_terms_rounding_check", sql`rounding IN ('half_up', 'down', 'up')`),
    check(
      "card_terms_payment_priority_check",
      sql`payment_priority IN ('fees_interest_principal', 'interest_principal_fees', 'principal_interest_fees')`,
    ),
  ],
);

export const cardStatements = sqliteTable(
  "card_statements",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull(),
    userId: integer("user_id").notNull(),
    periodStart: text("period_start").notNull(),
    periodEnd: text("period_end").notNull(),
    openingDebt: text("opening_debt").default("0").notNull(),
    closingDebt: text("closing_debt").default("0").notNull(),
    interestCharged: text("interest_charged").default("0").notNull(),
    feesCharged: text("fees_charged").default("0").notNull(),
    minPayment: text("min_payment"),
    graceDueAmount: text("grace_due_amount"),
    dueDate: text("due_date"),
    source: text().default("manual").notNull(),
    note: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("card_statements_account_period_idx").on(table.accountId, table.periodEnd),
    index("card_statements_user_due_date_idx").on(table.userId, table.dueDate),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "card_statements_account_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "card_statements_user_id_fkey",
    }).onDelete("cascade"),
    unique("card_statements_account_period_key").on(
      table.accountId,
      table.periodStart,
      table.periodEnd,
    ),
    check("card_statements_period_check", sql`period_end >= period_start`),
    check("card_statements_interest_check", sql`interest_charged >= 0`),
    check("card_statements_fees_check", sql`fees_charged >= 0`),
    check("card_statements_min_payment_check", sql`min_payment IS NULL OR min_payment >= 0`),
    check(
      "card_statements_grace_due_check",
      sql`grace_due_amount IS NULL OR grace_due_amount >= 0`,
    ),
    check("card_statements_source_check", sql`source IN ('manual', 'import')`),
  ],
);
