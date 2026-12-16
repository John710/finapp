/* FinApp - loan terms and generated repayment schedules (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  text,
  unique,
  varchar,
} from "drizzle-orm/mysql-core";
import { users } from "./auth.ts";
import { debts } from "./debts.ts";

export const loanTerms = mysqlTable(
  "loan_terms",
  {
    id: int().autoincrement().primaryKey(),
    debtId: int("debt_id").notNull(),
    userId: int("user_id").notNull(),
    annualRateBps: int("annual_rate_bps").notNull(),
    termMonths: int("term_months").notNull(),
    paymentType: varchar("payment_type", { length: 20 }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    firstPaymentDate: date("first_payment_date", { mode: "string" }).notNull(),
    contractPayment: decimal("contract_payment", { precision: 24, scale: 12 }),
    dayCount: varchar("day_count", { length: 20 }).default("actual365").notNull(),
    rounding: varchar({ length: 20 }).default("half_up").notNull(),
    note: text(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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

export const loanScheduleRows = mysqlTable(
  "loan_schedule_rows",
  {
    id: int().autoincrement().primaryKey(),
    debtId: int("debt_id").notNull(),
    userId: int("user_id").notNull(),
    loanTermId: int("loan_term_id").notNull(),
    position: int().notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    principalPart: decimal("principal_part", { precision: 24, scale: 12 }).notNull(),
    interestPart: decimal("interest_part", { precision: 24, scale: 12 }).notNull(),
    balanceAfter: decimal("balance_after", { precision: 24, scale: 12 }).notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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
