/* FinApp - loan terms and generated repayment schedules (SQLite). The three dialect copies are shape-identical conversions of each other. */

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
import { users } from "./auth.ts";
import { debts } from "./debts.ts";

export const loanTerms = sqliteTable(
  "loan_terms",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    debtId: integer("debt_id").notNull(),
    userId: integer("user_id").notNull(),
    annualRateBps: integer("annual_rate_bps").notNull(),
    termMonths: integer("term_months").notNull(),
    paymentType: text("payment_type").notNull(),
    startDate: text("start_date").notNull(),
    firstPaymentDate: text("first_payment_date").notNull(),
    contractPayment: text("contract_payment"),
    dayCount: text("day_count").default("actual365").notNull(),
    rounding: text().default("half_up").notNull(),
    note: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("loan_terms_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.debtId],
      foreignColumns: [debts.id],
      name: "loan_terms_debt_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "loan_terms_user_id_fkey",
    }).onDelete("cascade"),
    unique("loan_terms_debt_id_key").on(table.debtId),
    check("loan_terms_rate_check", sql`annual_rate_bps >= 0`),
    check("loan_terms_months_check", sql`term_months BETWEEN 1 AND 600`),
    check("loan_terms_payment_type_check", sql`payment_type IN ('annuity', 'differentiated')`),
    check("loan_terms_dates_check", sql`first_payment_date >= start_date`),
    check(
      "loan_terms_contract_payment_check",
      sql`contract_payment IS NULL OR contract_payment >= 0`,
    ),
    check("loan_terms_day_count_check", sql`day_count IN ('actual365', 'actualActual')`),
    check("loan_terms_rounding_check", sql`rounding IN ('half_up', 'down', 'up')`),
  ],
);

export const loanScheduleRows = sqliteTable(
  "loan_schedule_rows",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    debtId: integer("debt_id").notNull(),
    userId: integer("user_id").notNull(),
    loanTermId: integer("loan_term_id").notNull(),
    position: integer().notNull(),
    dueDate: text("due_date").notNull(),
    amount: text().notNull(),
    principalPart: text("principal_part").notNull(),
    interestPart: text("interest_part").notNull(),
    balanceAfter: text("balance_after").notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("loan_schedule_rows_debt_due_idx").on(table.debtId, table.dueDate),
    index("loan_schedule_rows_user_due_idx").on(table.userId, table.dueDate),
    foreignKey({
      columns: [table.debtId],
      foreignColumns: [debts.id],
      name: "loan_schedule_rows_debt_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "loan_schedule_rows_user_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.loanTermId],
      foreignColumns: [loanTerms.id],
      name: "loan_schedule_rows_loan_term_id_fkey",
    }).onDelete("cascade"),
    unique("loan_schedule_rows_debt_position_key").on(table.debtId, table.position),
    check("loan_schedule_rows_position_check", sql`position >= 1`),
    check("loan_schedule_rows_amount_check", sql`amount >= 0`),
    check("loan_schedule_rows_principal_check", sql`principal_part >= 0`),
    check("loan_schedule_rows_interest_check", sql`interest_part >= 0`),
    check("loan_schedule_rows_balance_check", sql`balance_after >= 0`),
  ],
);
