/* FinApp - entity sharing grants (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.ts";

export const entityShares = pgTable(
  "entity_shares",
  {
    id: serial().primaryKey().notNull(),
    entityType: varchar("entity_type", { length: 20 }).notNull(),
    entityId: integer("entity_id").notNull(),
    ownerId: integer("owner_id").notNull(),
    sharedWith: integer("shared_with"),
    permission: varchar({ length: 10 }).default("edit").notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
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
