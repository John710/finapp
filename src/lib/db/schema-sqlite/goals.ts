/* FinApp - savings goals with account/debt tracking (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";
import { debts } from "./debts.ts";

export const goals = sqliteTable(
  "goals",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    name: text().notNull(),
    targetAmount: text("target_amount").default("0").notNull(),
    initialAmount: text("initial_amount").default("0").notNull(),
    currency: text().default("USD").notNull(),
    targetDate: text("target_date"),
    trackingType: text("tracking_type").default("manual").notNull(),
    accountId: integer("account_id"),
    debtId: integer("debt_id"),
    archivedAt: text("archived_at"),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
  },
  (table) => [
    index("goals_user_id_archived_at_idx").on(table.userId, table.archivedAt),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "goals_account_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.debtId],
      foreignColumns: [debts.id],
      name: "goals_debt_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "goals_user_id_fkey",
    }).onDelete("cascade"),
    check("goals_tracking_type_check", sql`tracking_type IN ('manual', 'account', 'debt')`),
  ],
);
