/* FinApp - import rules (conditions/actions as JSON) (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";

export const rules = sqliteTable(
  "rules",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    name: text().notNull(),
    conditionsOp: text("conditions_op").default("and").notNull(),
    conditions: text({ mode: "json" }).default([]).notNull(),
    actions: text({ mode: "json" }).default([]).notNull(),
    priority: integer().default(100).notNull(),
    isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
    packKey: text("pack_key"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("rules_user_id_priority_idx").on(table.userId, table.priority),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "rules_user_id_fkey",
    }).onDelete("cascade"),
  ],
);
