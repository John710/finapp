/* FinApp - entity sharing grants (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { users } from "./auth.ts";

export const entityShares = mysqlTable(
  "entity_shares",
  {
    id: int().autoincrement().primaryKey(),
    entityType: varchar("entity_type", { length: 20 }).notNull(),
    entityId: int("entity_id").notNull(),
    ownerId: int("owner_id").notNull(),
    sharedWith: int("shared_with"),
    permission: varchar({ length: 10 }).default("edit").notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("entity_shares_owner_id_idx").on(table.ownerId),
    index("entity_shares_shared_with_idx").on(table.sharedWith),
    uniqueIndex("entity_shares_target_unique").on(
      table.entityType,
      table.entityId,
      table.sharedWith,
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
