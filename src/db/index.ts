import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzleMysql } from "drizzle-orm/mysql2";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { createPool as createMysqlPool } from "mysql2/promise";
import { Pool as PgPool } from "pg";
import { databaseUrl, dialect } from "./dialect.ts";
import * as mysqlSchema from "./schema-mysql/index.ts";
import * as pgSchema from "./schema-pg/index.ts";
import * as sqliteSchema from "./schema-sqlite/index.ts";

export { dialect } from "./dialect.ts";
export { schema } from "./schema.ts";

function resolveDbFile(url: string): string {
  const file = url.replace(/^file:/, "");
  return path.isAbsolute(file)
    ? file
    : path.resolve(/* turbopackIgnore: true */ process.cwd(), file);
}

let dbImpl: unknown;
if (dialect === "pg") {
  const pool = new PgPool({ connectionString: databaseUrl });
  dbImpl = drizzlePg(pool, { schema: pgSchema });
} else if (dialect === "mysql") {
  const pool = createMysqlPool(databaseUrl);
  dbImpl = drizzleMysql(pool, { schema: mysqlSchema, mode: "default" });
} else {
  const dbFile = resolveDbFile(databaseUrl);
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const sqlite = new Database(dbFile);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  dbImpl = drizzleSqlite(sqlite, { schema: sqliteSchema });
}

/**
 * The driver of the active dialect, typed as the sqlite one: the three schemas
 * are shape-identical conversions and every query goes through the builder, so
 * the app code is written once against this type.
 */
export const db = dbImpl as unknown as BetterSQLite3Database<typeof sqliteSchema>;
export type DB = typeof db;
