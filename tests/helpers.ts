/** FinApp — shared test helpers: the temporary-database migrator. */
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Applies the shipped SQLite migrations to the test DATABASE_URL file. */
export async function migrateTestDb(): Promise<void> {
  const Database = (await import("better-sqlite3")).default;
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");
  const file = (process.env.DATABASE_URL ?? "").replace(/^file:/, "");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const folder = path.join(here, "..", "src", "db", "migrations-sqlite");
  const sqlite = new Database(file);
  sqlite.pragma("foreign_keys = ON");
  migrate(drizzle(sqlite), { migrationsFolder: folder });
  sqlite.close();
}
