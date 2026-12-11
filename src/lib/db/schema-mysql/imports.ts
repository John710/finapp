/* FinApp - statement import log (MySQL). The three dialect copies are shape-identical conversions of each other. */

import { sql } from "drizzle-orm";
import {
  datetime,
  foreignKey,
  index,
  int,
  mysqlTable,
  primaryKey,
  varchar,
} from "drizzle-orm/mysql-core";
import { accounts } from "./accounts.ts";
import { users } from "./auth.ts";

export const importLog = mysqlTable(
  "import_log",
  {
    id: int().autoincrement().primaryKey(),
    userId: int("user_id").notNull(),
    format: varchar({ length: 10 }).notNull(),
    filename: varchar({ length: 255 }),
    accountId: int("account_id"),
    rowsTotal: int("rows_total").default(0).notNull(),
    rowsCreated: int("rows_created").default(0).notNull(),
    rowsDuplicate: int("rows_duplicate").default(0).notNull(),
    rowsSkipped: int("rows_skipped").default(0).notNull(),
    rowsFailed: int("rows_failed").default(0).notNull(),
    createdAt: datetime("created_at", { mode: "string" }).default(sql`CURRENT_TIMESTAMP`).notNull(),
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
