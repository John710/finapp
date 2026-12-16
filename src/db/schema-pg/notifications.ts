/* FinApp - in-app notifications and web-push subscriptions (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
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
    /** Set while the notification is unread, so a repeat raises nothing (the HomeHub pattern). */
    activeDedupeKey: text("active_dedupe_key"),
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
    uniqueIndex("notification_active_dedupe_unique").on(table.userId, table.activeDedupeKey),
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
  ],
);

/** A lease row (lib/db-lock.ts, the HomeHub pattern): the unique key admits one holder. */
export const notificationState = pgTable(
  "notification_state",
  {
    id: serial().primaryKey().notNull(),
    stateKey: varchar("state_key", { length: 191 }).notNull(),
    valueJson: text("value_json").notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" })
      .default(sql`CURRENT_TIMESTAMP`)
      .notNull(),
  },
  (table) => [uniqueIndex("notification_state_key_unique").on(table.stateKey)],
);
