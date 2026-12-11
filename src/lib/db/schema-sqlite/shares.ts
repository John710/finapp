/* FinApp - entity sharing grants (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";

export const entityShares = sqliteTable(
  "entity_shares",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    ownerId: integer("owner_id").notNull(),
    sharedWith: integer("shared_with"),
    permission: text().default("edit").notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("entity_shares_owner_id_idx").on(table.ownerId),
    index("entity_shares_shared_with_idx").on(table.sharedWith),
    uniqueIndex("entity_shares_target_unique").on(
      sql`entity_type`,
      sql`entity_id`,
      sql`COALESCE(shared_with, 0)`,
    ),
    foreignKey({
      columns: [table.ownerId],
      foreignColumns: [users.id],
      name: "entity_shares_owner_id_fkey",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.sharedWith],
      foreignColumns: [users.id],
      name: "entity_shares_shared_with_fkey",
    }).onDelete("cascade"),
  ],
);
