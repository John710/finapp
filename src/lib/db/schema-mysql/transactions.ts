/* FinApp - transactions, splits/transfers and their attachments (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { accounts, categories } from "./accounts.ts";
import { users } from "./auth.ts";
import { recurringRules } from "./recurring.ts";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    // mediumblob: attachments are capped at 5 MiB, far past plain blob's 64 KiB.
    return "mediumblob";
  },
});

export const transactions = mysqlTable(
  "transactions",
  {
    id: int().autoincrement().primaryKey(),
    accountId: int("account_id").notNull(),
    categoryId: int("category_id"),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    type: varchar({ length: 10 }).notNull(),
    date: date({ mode: "string" }).default(sql`CURRENT_DATE`).notNull(),
    note: text(),
    transferToAccountId: int("transfer_to_account_id"),
    recurringRuleId: int("recurring_rule_id"),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id").notNull(),
    transferPairId: int("transfer_pair_id"),
    parentId: int("parent_id"),
    isSplit: boolean("is_split").default(false).notNull(),
    createdBy: int("created_by"),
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
    uniqueIndex("transactions_recurring_occ_uniq").on(table.recurringRuleId, table.date),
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

export const attachments = mysqlTable(
  "attachments",
  {
    id: int().autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    transactionId: int("transaction_id").notNull(),
    filename: varchar({ length: 255 }).notNull(),
    mime: varchar({ length: 100 }).notNull(),
    size: int().notNull(),
    data: bytea("data").notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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
