/* FinApp - debts with payments and installment schedules (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  text,
  unique,
  varchar,
} from "drizzle-orm/mysql-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const debts = mysqlTable(
  "debts",
  {
    id: int().autoincrement().primaryKey(),
    name: varchar({ length: 100 }).notNull(),
    counterparty: varchar({ length: 100 }).notNull(),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    type: varchar({ length: 10 }).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    description: text(),
    status: varchar({ length: 10 }).default("active").notNull(),
    accountId: int("account_id"),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id").notNull(),
    autoPaid: boolean("auto_paid").default(false).notNull(),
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

export const debtPayments = mysqlTable(
  "debt_payments",
  {
    id: int().autoincrement().primaryKey(),
    debtId: int("debt_id").notNull(),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    note: text(),
    accountId: int("account_id"),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id").notNull(),
    createdBy: int("created_by"),
    installmentId: int("installment_id"),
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

export const debtInstallments = mysqlTable(
  "debt_installments",
  {
    id: int().autoincrement().primaryKey(),
    debtId: int("debt_id").notNull(),
    userId: int("user_id").notNull(),
    position: int().notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    status: varchar({ length: 10 }).default("due").notNull(),
    paidOn: date("paid_on", { mode: "string" }),
    note: text(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("debt_installments_due_date_due_idx").on(table.dueDate),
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
