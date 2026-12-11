/* FinApp - debts with payments and installment schedules (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const debts = pgTable(
  "debts",
  {
    id: serial().primaryKey().notNull(),
    name: varchar({ length: 100 }).notNull(),
    counterparty: varchar({ length: 100 }).notNull(),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    type: varchar({ length: 10 }).notNull(),
    dueDate: date("due_date"),
    description: text(),
    status: varchar({ length: 10 }).default("active").notNull(),
    accountId: integer("account_id"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
    userId: integer("user_id").notNull(),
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

export const debtPayments = pgTable(
  "debt_payments",
  {
    id: serial().primaryKey().notNull(),
    debtId: integer("debt_id").notNull(),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    note: text(),
    accountId: integer("account_id"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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

export const debtInstallments = pgTable(
  "debt_installments",
  {
    id: serial().primaryKey().notNull(),
    debtId: integer("debt_id").notNull(),
    userId: integer("user_id").notNull(),
    position: integer().notNull(),
    dueDate: date("due_date").notNull(),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    status: varchar({ length: 10 }).default("due").notNull(),
    paidOn: date("paid_on"),
    note: text(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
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
