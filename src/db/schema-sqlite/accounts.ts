/* FinApp - accounts, categories, tags and currencies (SQLite). The three dialect copies are shape-identical conversions of each other. */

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
import { users } from "./auth.ts";
import { transactions } from "./transactions.ts";

export const accounts = sqliteTable(
  "accounts",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    type: text().notNull(),
    currency: text().default("USD").notNull(),
    balance: text().default("0").notNull(),
    color: text(),
    icon: text(),
    targetAmount: text("target_amount").default("0"),
    isArchived: integer("is_archived", { mode: "boolean" }).default(false).notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
    userId: integer("user_id").notNull(),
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

export const categories = sqliteTable(
  "categories",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    type: text().notNull(),
    color: text(),
    icon: text(),
    iconCustom: text("icon_custom"),
    parentId: integer("parent_id"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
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

export const tags = sqliteTable(
  "tags",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    color: text(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [unique("tags_name_unique").on(table.name)],
);

export const transactionTags = sqliteTable(
  "transaction_tags",
  {
    transactionId: integer("transaction_id").notNull(),
    tagId: integer("tag_id").notNull(),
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

export const currencies = sqliteTable("currencies", {
  code: text().primaryKey().notNull(),
  name: text().notNull(),
  symbol: text(),
  isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
});

export const exchangeRates = sqliteTable(
  "exchange_rates",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    fromCurrency: text("from_currency").notNull(),
    toCurrency: text("to_currency").notNull(),
    rate: text().notNull(),
    source: text().notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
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
