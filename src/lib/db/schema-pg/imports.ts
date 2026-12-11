/* FinApp - statement import log (PostgreSQL). The three dialect copies are shape-identical conversions of each other. */

import {
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const importLog = pgTable(
  "import_log",
  {
    id: serial().primaryKey().notNull(),
    userId: integer("user_id").notNull(),
    format: varchar({ length: 10 }).notNull(),
    filename: varchar({ length: 255 }),
    accountId: integer("account_id"),
    rowsTotal: integer("rows_total").default(0).notNull(),
    rowsCreated: integer("rows_created").default(0).notNull(),
    rowsDuplicate: integer("rows_duplicate").default(0).notNull(),
    rowsSkipped: integer("rows_skipped").default(0).notNull(),
    rowsFailed: integer("rows_failed").default(0).notNull(),
    createdAt: timestamp("created_at", { mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("import_log_user_id_created_at_idx").on(table.userId, table.createdAt),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: "import_log_account_id_fkey",
    }).onDelete("set null"),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: "import_log_user_id_fkey",
    }).onDelete("cascade"),
  ],
);
