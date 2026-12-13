/* FinApp - accounts, categories, tags and currencies (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
import { users } from "./auth.ts";
import { transactions } from "./transactions.ts";

export const accounts = mysqlTable(
  "accounts",
  {
    id: int().autoincrement().primaryKey(),
    name: varchar({ length: 100 }).notNull(),
    type: varchar({ length: 20 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    balance: decimal({ precision: 24, scale: 12 }).default("0").notNull(),
    color: varchar({ length: 7 }),
    icon: varchar({ length: 50 }),
    targetAmount: decimal("target_amount", { precision: 24, scale: 12 }).default("0"),
    isArchived: boolean("is_archived").default(false).notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    sortOrder: int("sort_order").default(0).notNull(),
    userId: int("user_id").notNull(),
  },
  (table) => [
    index("accounts_type_sort_order_idx").on(table.type, table.sortOrder),
    index("accounts_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "accounts_user_id_fkey",
    }).onDelete("cascade"),
    unique("accounts_user_id_name_unique").on(table.name, table.userId),
  ],
);

export const categories = mysqlTable(
  "categories",
  {
    id: int().autoincrement().primaryKey(),
    name: varchar({ length: 100 }).notNull(),
    type: varchar({ length: 10 }).notNull(),
    color: varchar({ length: 7 }),
    icon: varchar({ length: 50 }),
    iconCustom: text("icon_custom"),
    parentId: int("parent_id"),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: "categories_parent_id_fkey",
    }).onDelete("set null"),
    unique("categories_name_type_unique").on(table.name, table.type),
    check("categories_type_check", sql`type IN ('income', 'expense')`),
  ],
);

export const tags = mysqlTable(
  "tags",
  {
    id: int().autoincrement().primaryKey(),
    name: varchar({ length: 50 }).notNull(),
    color: varchar({ length: 7 }),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [unique("tags_name_unique").on(table.name)],
);

export const transactionTags = mysqlTable(
  "transaction_tags",
  {
    transactionId: int("transaction_id").notNull(),
    tagId: int("tag_id").notNull(),
  },
  (table) => [
    index("transaction_tags_tag_id_idx").on(table.tagId),
    foreignKey({
      columns: [table.tagId],
      foreignColumns: [tags.id],
      name: "transaction_tags_tag_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.transactionId],
      foreignColumns: [transactions.id],
      name: "transaction_tags_transaction_id_fkey",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.tagId, table.transactionId], name: "transaction_tags_pkey" }),
  ],
);

export const currencies = mysqlTable("currencies", {
  code: varchar({ length: 3 }).primaryKey().notNull(),
  name: varchar({ length: 50 }).notNull(),
  symbol: varchar({ length: 5 }),
  isActive: boolean("is_active").default(true).notNull(),
});

export const exchangeRates = mysqlTable(
  "exchange_rates",
  {
    id: int().autoincrement().primaryKey(),
    fromCurrency: varchar("from_currency", { length: 20 }).notNull(),
    toCurrency: varchar("to_currency", { length: 20 }).notNull(),
    rate: decimal({ precision: 30, scale: 18 }).notNull(),
    source: varchar({ length: 20 }).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("exchange_rates_pair_updated_at_idx").on(
      table.fromCurrency,
      table.toCurrency,
      table.updatedAt,
    ),
    index("exchange_rates_updated_at_idx").on(table.updatedAt),
  ],
);
