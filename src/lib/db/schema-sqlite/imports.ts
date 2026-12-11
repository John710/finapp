/* FinApp - statement import log (SQLite). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const importLog = sqliteTable(
  "import_log",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    format: text().notNull(),
    filename: text(),
    accountId: integer("account_id"),
    rowsTotal: integer("rows_total").default(0).notNull(),
    rowsCreated: integer("rows_created").default(0).notNull(),
    rowsDuplicate: integer("rows_duplicate").default(0).notNull(),
    rowsSkipped: integer("rows_skipped").default(0).notNull(),
    rowsFailed: integer("rows_failed").default(0).notNull(),
    createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`).notNull(),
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
