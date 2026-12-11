/**
 * Runtime migrator: applies SQL migrations on container start — without drizzle-kit and
 * without installed dev dependencies. The folder follows the DATABASE_URL dialect:
 * sqlite -> db/migrations-sqlite/, postgres -> db/migrations-pg/, mysql -> db/migrations-mysql/.
 *
 * Run: node scripts/migrate.mjs
 */
import fs from "node:fs";
import path from "node:path";

const url = process.env.DATABASE_URL ?? "file:./data/finapp.db";
const dialect = /^(postgres|postgresql):\/\//.test(url)
  ? "pg"
  : /^mysql:\/\//.test(url)
    ? "mysql"
    : "sqlite";

function databaseName(u) {
  try {
    return decodeURIComponent(new URL(u).pathname.replace(/^\//, "")) || "(none)";
  } catch {
    return "(unknown)";
  }
}

// A database server that is still starting (or restarting after its own first
// init) refuses connections for a while — retry the apply instead of failing
// the boot. Already-applied migrations are skipped by the migrator's journal.
function isConnectionError(err) {
  const code = String(err?.cause?.code ?? err?.code ?? "");
  return /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|PROTOCOL_CONNECTION_LOST|Connection lost/.test(
    code || String(err?.message ?? ""),
  );
}

async function migrateWithRetry(apply, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      await apply();
      return;
    } catch (err) {
      if (attempt >= 10 || !isConnectionError(err)) throw err;
      console.log(`[migrate] ${label} not ready (attempt ${attempt}/10), retrying in 3s...`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

const dbDir = path.join(import.meta.dirname, "..", "db");

if (dialect === "pg") {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url });
  await migrateWithRetry(
    () =>
      migrate(drizzle(pool), {
        migrationsFolder: path.join(dbDir, "migrations-pg"),
      }),
    "pg",
  );
  await pool.end();
  console.log(`[migrate] applied. dialect=pg database=${databaseName(url)}`);
} else if (dialect === "mysql") {
  const { createPool } = await import("mysql2/promise");
  const { drizzle } = await import("drizzle-orm/mysql2");
  const { migrate } = await import("drizzle-orm/mysql2/migrator");
  const pool = createPool(url);
  await migrateWithRetry(
    () =>
      migrate(drizzle(pool), {
        migrationsFolder: path.join(dbDir, "migrations-mysql"),
      }),
    "mysql",
  );
  await pool.end();
  console.log(`[migrate] applied. dialect=mysql database=${databaseName(url)}`);
} else {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const { migrate } = await import("drizzle-orm/better-sqlite3/migrator");

  function resolveDbFile(databaseUrl) {
    const file = databaseUrl.replace(/^file:/, "");
    return path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
  }

  const dbFile = resolveDbFile(url);
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  const sqlite = new Database(dbFile);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  migrate(drizzle(sqlite), {
    migrationsFolder: path.join(dbDir, "migrations-sqlite"),
  });

  sqlite.close();
  console.log("[migrate] applied. database:", dbFile);
}
