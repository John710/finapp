/* FinApp - in-app notifications and web-push subscriptions (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";

export const notifications = sqliteTable(
  "notifications",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    type: text().notNull(),
    title: text().notNull(),
    message: text().notNull(),
    data: text({ mode: "json" }).default({}),
    isRead: integer("is_read", { mode: "boolean" }).default(false).notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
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

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    endpoint: text().notNull(),
    p256Dh: text().notNull(),
    auth: text().notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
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
