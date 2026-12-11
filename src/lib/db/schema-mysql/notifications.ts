/* FinApp - in-app notifications and web-push subscriptions (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  datetime,
  foreignKey,
  index,
  int,
  json,
  mysqlTable,
  text,
  unique,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { users } from "./auth.ts";

export const notifications = mysqlTable(
  "notifications",
  {
    id: int().autoincrement().primaryKey(),
    type: varchar({ length: 50 }).notNull(),
    title: text().notNull(),
    message: text().notNull(),
    data: json().default({}),
    isRead: boolean("is_read").default(false).notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id"),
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

export const pushSubscriptions = mysqlTable(
  "push_subscriptions",
  {
    id: int().autoincrement().primaryKey(),
    // 191, not the sqlite/pg 768: under utf8mb4 the indexed column must fit
    // MySQL's 3072-byte key limit together with user_id.
    endpoint: varchar({ length: 191 }).notNull(),
    p256Dh: text().notNull(),
    auth: text().notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    userId: int("user_id").notNull(),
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
