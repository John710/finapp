/* FinApp - in-app notifications and web-push subscriptions (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./auth.ts";

export const notifications = pgTable(
  "notifications",
  {
    id: serial().primaryKey().notNull(),
    type: varchar({ length: 50 }).notNull(),
    title: text().notNull(),
    message: text().notNull(),
    data: jsonb().default({}),
    isRead: boolean("is_read").default(false).notNull(),
    createdAt: timestamp("created_at", { mode: "string" })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    userId: integer("user_id"),
  },
  (table) => [
    index("notifications_created_at_idx").on(table.createdAt),
    index("notifications_is_read_idx").on(table.isRead),
    index("notifications_user_id_created_at_idx").on(table.userId, table.createdAt),
    index("notifications_user_id_idx").on(table.userId),
    index("notifications_user_id_is_read_idx").on(table.userId, table.isRead),
    index("notifications_user_id_type_created_at_idx").on(
      table.userId,
      table.type,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "notifications_user_id_fkey",
    }).onDelete("cascade"),
  ],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial().primaryKey().notNull(),
    endpoint: text().notNull(),
    p256Dh: text().notNull(),
    auth: text().notNull(),
    createdAt: timestamp("created_at", { mode: "string" })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
    userId: integer("user_id").notNull(),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique_index").on(table.endpoint),
    index("push_subscriptions_user_id_idx").on(table.userId),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "push_subscriptions_user_id_fkey",
    }).onDelete("cascade"),
    unique("push_subscriptions_user_id_endpoint_unique").on(table.endpoint, table.userId),
  ],
);
