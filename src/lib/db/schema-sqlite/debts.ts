/* FinApp - debts with payments and installment schedules (SQLite). The three dialect copies are shape-identical conversions of each other. */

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
} from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const debts = sqliteTable(
  "debts",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    counterparty: text().notNull(),
    amount: text().notNull(),
    currency: text().default("USD").notNull(),
    type: text().notNull(),
    dueDate: text("due_date"),
    description: text(),
    status: text().default("active").notNull(),
    accountId: integer("account_id"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: integer("user_id").notNull(),
    autoPaid: integer("auto_paid", { mode: "boolean" }).default(false).notNull(),
  },
  (table) => [
    index("debts_account_id_idx").on(table.accountId),
    index("debts_user_id_idx").on(table.userId),
    index("debts_user_id_status_due_date_idx").on(table.userId, table.status, table.dueDate),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "debts_account_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "debts_user_id_fkey",
    }).onDelete("cascade"),
    check("debts_type_check", sql`type IN ('lend', 'borrow')`),
  ],
);

export const debtPayments = sqliteTable(
  "debt_payments",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    debtId: integer("debt_id").notNull(),
    amount: text().notNull(),
    currency: text().default("USD").notNull(),
    note: text(),
    accountId: integer("account_id"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: integer("user_id").notNull(),
    createdBy: integer("created_by"),
    installmentId: integer("installment_id"),
  },
  (table) => [
    index("debt_payments_debt_id_idx").on(table.debtId),
    index("debt_payments_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "debt_payments_account_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: "debt_payments_created_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.debtId],
      foreignColumns: [debts.id],
      name: "debt_payments_debt_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.installmentId],
      foreignColumns: [debtInstallments.id],
      name: "debt_payments_installment_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "debt_payments_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const debtInstallments = sqliteTable(
  "debt_installments",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    debtId: integer("debt_id").notNull(),
    userId: integer("user_id").notNull(),
    position: integer().notNull(),
    dueDate: text("due_date").notNull(),
    amount: text().notNull(),
    status: text().default("due").notNull(),
    paidOn: text("paid_on"),
    note: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("debt_installments_due_date_due_idx").on(table.dueDate).where(sql`((status) = 'due')`),
    index("debt_installments_user_id_due_date_idx").on(table.userId, table.dueDate),
    foreignKey({
      columns: [table.debtId],
      foreignColumns: [debts.id],
      name: "debt_installments_debt_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "debt_installments_user_id_fkey",
    }).onDelete("cascade"),
    unique("debt_installments_debt_id_due_date_key").on(table.debtId, table.dueDate),
    unique("debt_installments_debt_id_position_key").on(table.debtId, table.position),
    check("debt_installments_amount_check", sql`amount > 0`),
    check("debt_installments_status_check", sql`status IN ('due', 'paid', 'skipped')`),
  ],
);
