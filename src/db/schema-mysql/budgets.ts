/* FinApp - budgets and their tag links (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  varchar,
} from "drizzle-orm/mysql-core";
import { categories, tags } from "./accounts.ts";
import { users } from "./auth.ts";

export const budgets = mysqlTable(
  "budgets",
  {
    id: int().autoincrement().primaryKey(),
    categoryId: int("category_id"),
    amount: decimal({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    period: varchar({ length: 10 }).default("month").notNull(),
    startDate: date("start_date", { mode: "string" }).default(sql`CURRENT_DATE`).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id").notNull(),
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

export const budgetTags = mysqlTable(
  "budget_tags",
  {
    budgetId: int("budget_id").notNull(),
    tagId: int("tag_id").notNull(),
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
