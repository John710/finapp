/* FinApp - savings goals with account/debt tracking (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";
import { debts } from "./debts.ts";

export const goals = pgTable(
  "goals",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    name: varchar({ length: 100 }).notNull(),
    targetAmount: numeric("target_amount", { precision: 24, scale: 12 }).default("0").notNull(),
    initialAmount: numeric("initial_amount", { precision: 24, scale: 12 }).default("0").notNull(),
    currency: varchar({ length: 10 }).default("USD").notNull(),
    targetDate: date("target_date"),
    trackingType: varchar("tracking_type", { length: 10 }).default("manual").notNull(),
    accountId: integer("account_id"),
    debtId: integer("debt_id"),
    archivedAt: timestamp("archived_at", { mode: "string" }),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "string" }).defaultNow().notNull(),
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
