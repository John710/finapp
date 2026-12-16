/* FinApp - budgets and their tag links (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { categories, tags } from "./accounts.ts";
import { users } from "./auth.ts";

export const budgets = pgTable(
  "budgets",
  {
    id: serial().primaryKey().notNull(),
    categoryId: integer("category_id"),
    amount: numeric({ precision: 24, scale: 12 }).notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    period: varchar({ length: 10 }).default("month").notNull(),
    startDate: date("start_date").default(sql`CURRENT_DATE`).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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

export const budgetTags = pgTable(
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
