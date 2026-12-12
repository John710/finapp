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
    /** Set while the notification is unread, so a repeat raises nothing (the HomeHub pattern). */
    activeDedupeKey: varchar("active_dedupe_key", { length: 191 }),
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
    uniqueIndex("notification_active_dedupe_unique").on(table.userId, table.activeDedupeKey),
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
    // 768 like the route's cap: under utf8mb4 that is exactly MySQL's 3072-byte
    // single-column key limit, which the endpoint-only unique index needs.
    endpoint: varchar({ length: 768 }).notNull(),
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
  ],
);

/** A lease row (lib/db-lock.ts, the HomeHub pattern): the unique key admits one holder. */
export const notificationState = mysqlTable(
  "notification_state",
  {
    id: int().autoincrement().primaryKey(),
    stateKey: varchar("state_key", { length: 191 }).notNull(),
    valueJson: text("value_json").notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [uniqueIndex("notification_state_key_unique").on(table.stateKey)],
);
