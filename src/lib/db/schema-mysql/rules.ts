/* FinApp - import rules (conditions/actions as JSON) (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  datetime,
  foreignKey,
  index,
  int,
  json,
  mysqlTable,
  primaryKey,
  varchar,
} from "drizzle-orm/mysql-core";
import { users } from "./auth.ts";

export const rules = mysqlTable(
  "rules",
  {
    id: int().autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    name: varchar({ length: 120 }).notNull(),
    conditionsOp: varchar("conditions_op", { length: 3 }).default("and").notNull(),
    conditions: json().default([]).notNull(),
    actions: json().default([]).notNull(),
    priority: int().default(100).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    packKey: varchar("pack_key", { length: 40 }),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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
