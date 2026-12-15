/* FinApp - transactions, splits/transfers and their attachments (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { accounts, categories } from "./accounts.ts";
import { users } from "./auth.ts";
import { recurringRules } from "./recurring.ts";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const transactions = pgTable(
  "transactions",
  {
    id: serial().primaryKey().notNull(),
    accountId: integer("account_id").notNull(),
    categoryId: integer("category_id"),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    type: varchar({ length: 10 }).notNull(),
    date: date().default(sql`CURRENT_DATE`).notNull(),
    note: text(),
    transferToAccountId: integer("transfer_to_account_id"),
    recurringRuleId: integer("recurring_rule_id"),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
    userId: integer("user_id").notNull(),
    transferPairId: integer("transfer_pair_id"),
    parentId: integer("parent_id"),
    isSplit: boolean("is_split").default(false).notNull(),
    createdBy: integer("created_by"),
    originalNote: text("original_note"),
    dedupHash: varchar("dedup_hash", { length: 64 }),
    operationKind: varchar("operation_kind", { length: 30 }).default("regular").notNull(),
    postingDate: date("posting_date", { mode: "string" }),
    postingStatus: varchar("posting_status", { length: 20 }).default("posted").notNull(),
  },
  (table) => [
    index("idx_transactions_user_category").on(table.userId, table.categoryId),
    index("idx_transactions_user_date").on(table.userId, table.date),
    index("transactions_account_id_date_idx").on(table.accountId, table.date),
    index("transactions_parent_id_idx").on(table.parentId),
    uniqueIndex("transactions_recurring_occ_uniq")
      .on(table.recurringRuleId, table.date)
      .where(sql`(recurring_rule_id IS NOT NULL)`),
    index("transactions_transfer_pair_id_idx").on(table.transferPairId),
    index("transactions_transfer_to_account_id_idx").on(table.transferToAccountId),
    uniqueIndex("transactions_user_id_dedup_hash_key").on(table.userId, table.dedupHash),
    index("transactions_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "transactions_account_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [categories.id],
      name: "transactions_category_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: "transactions_created_by_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: "transactions_parent_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.recurringRuleId],
      foreignColumns: [recurringRules.id],
      name: "transactions_recurring_rule_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.transferPairId],
      foreignColumns: [table.id],
      name: "transactions_transfer_pair_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.transferToAccountId],
      foreignColumns: [accounts.id],
      name: "transactions_transfer_to_account_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "transactions_user_id_fkey",
    }).onDelete("cascade"),
    check("transactions_type_check", sql`type IN ('income', 'expense', 'transfer')`),
    check(
      "transactions_operation_kind_check",
      sql`operation_kind IN ('regular', 'purchase', 'cash_withdrawal', 'fee', 'interest_charge', 'refund', 'repayment', 'principal_payment', 'interest_payment')`,
    ),
    check("transactions_posting_status_check", sql`posting_status IN ('posted', 'pending')`),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    transactionId: integer("transaction_id").notNull(),
    filename: varchar({ length: 255 }).notNull(),
    mime: varchar({ length: 100 }).notNull(),
    size: integer().notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("attachments_user_id_transaction_id_idx").on(table.userId, table.transactionId),
    foreignKey({
      columns: [table.transactionId],
      foreignColumns: [transactions.id],
      name: "attachments_transaction_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "attachments_user_id_fkey",
    }).onDelete("cascade"),
  ],
);
