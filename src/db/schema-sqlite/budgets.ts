/* FinApp - budgets and their tag links (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { categories, tags } from "./accounts.ts";
import { users } from "./auth.ts";

export const budgets = sqliteTable(
  "budgets",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id"),
    amount: text().notNull(),
    currency: text().default("USD").notNull(),
    period: text().default("month").notNull(),
    startDate: text("start_date").default(sql`CURRENT_DATE`).notNull(),
    isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: integer("user_id").notNull(),
  },
  (table) => [
    index("budgets_category_id_idx").on(table.categoryId),
    index("budgets_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.categoryId],
      foreignColumns: [categories.id],
      name: "budgets_category_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "budgets_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const budgetTags = sqliteTable(
  "budget_tags",
  {
    budgetId: integer("budget_id").notNull(),
    tagId: integer("tag_id").notNull(),
  },
  (table) => [
    index("budget_tags_tag_id_idx").on(table.tagId),
    foreignKey({
      columns: [table.budgetId],
      foreignColumns: [budgets.id],
      name: "budget_tags_budget_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.tagId],
      foreignColumns: [tags.id],
      name: "budget_tags_tag_id_fkey",
    }).onDelete("cascade"),
    primaryKey({ columns: [table.budgetId, table.tagId], name: "budget_tags_pk" }),
  ],
);
