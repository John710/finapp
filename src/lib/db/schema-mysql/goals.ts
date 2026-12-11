/* FinApp - savings goals with account/debt tracking (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  date,
  datetime,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  varchar,
} from "drizzle-orm/mysql-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";
import { debts } from "./debts.ts";

export const goals = mysqlTable(
  "goals",
  {
    id: int().autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    name: varchar({ length: 100 }).notNull(),
    targetAmount: decimal("target_amount", { precision: 24, scale: 12 }).default("0").notNull(),
    initialAmount: decimal("initial_amount", { precision: 24, scale: 12 }).default("0").notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    targetDate: date("target_date", { mode: "string" }),
    trackingType: varchar("tracking_type", { length: 10 }).default("manual").notNull(),
    accountId: int("account_id"),
    debtId: int("debt_id"),
    archivedAt: datetime("archived_at", { mode: "string" }),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
    updatedAt: datetime("updated_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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
