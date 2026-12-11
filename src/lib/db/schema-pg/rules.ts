/* FinApp - import rules (conditions/actions as JSON) (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.ts";

export const rules = pgTable(
  "rules",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    name: varchar({ length: 120 }).notNull(),
    conditionsOp: varchar("conditions_op", { length: 3 }).default("and").notNull(),
    conditions: jsonb().default([]).notNull(),
    actions: jsonb().default([]).notNull(),
    priority: integer().default(100).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    packKey: varchar("pack_key", { length: 40 }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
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
