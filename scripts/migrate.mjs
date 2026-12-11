/**
 * Runtime migrator: applies SQL migrations on container start — without drizzle-kit and
 * without installed dev dependencies. The folder follows the DATABASE_URL dialect:
 * sqlite -> src/lib/db/migrations-sqlite/, postgres -> src/lib/db/migrations-pg/,
 * mysql -> src/lib/db/migrations-mysql/.
 *
 * Run: node scripts/migrate.mjs
 */
import crypto from "node:crypto";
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

const dbDir = path.join(import.meta.dirname, "..", "src", "lib", "db");

// A database created by the pre-Drizzle migration history (node-pg-migrate)
// already carries the 0000 schema but no drizzle journal: applying 0000
// again would collide on its constraints. Detect that state and mark the
// baseline migration as applied, so only the newer ones run.
function baselineEntry(folder) {
  const journal = JSON.parse(fs.readFileSync(path.join(folder, "meta", "_journal.json"), "utf8"));
  const first = journal.entries[0];
  const sqlText = fs.readFileSync(path.join(folder, `${first.tag}.sql`), "utf8");
  return {
    hash: crypto.createHash("sha256").update(sqlText).digest("hex"),
    when: first.when,
  };
}

if (dialect === "pg") {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url });
  await migrateWithRetry(async () => {
    const folder = path.join(dbDir, "migrations-pg");
    const tables = await pool.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users'",
    );
    if (tables.rows.length > 0) {
      await pool.query('CREATE SCHEMA IF NOT EXISTS "drizzle"');
      await pool.query(
        'CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)',
      );
      const count = await pool.query(
        'SELECT count(*)::int AS n FROM "drizzle"."__drizzle_migrations"',
      );
      if (count.rows[0].n === 0) {
        const { hash, when } = baselineEntry(folder);
        await pool.query(
          'INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)',
          [hash, when],
        );
        console.log("[migrate] existing database detected; baseline migration marked as applied");
      }
    }
    await migrate(drizzle(pool), { migrationsFolder: folder });
  }, "pg");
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

  const folder = path.join(dbDir, "migrations-sqlite");
  const hasUsers = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get();
  if (hasUsers) {
    sqlite.exec(
      "CREATE TABLE IF NOT EXISTS __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)",
    );
    const count = sqlite.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get();
    if (count.n === 0) {
      const { hash, when } = baselineEntry(folder);
      sqlite
        .prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)")
        .run(hash, when);
      console.log("[migrate] existing database detected; baseline migration marked as applied");
    }
  }

  migrate(drizzle(sqlite), {
    migrationsFolder: folder,
  });

  sqlite.close();
  console.log("[migrate] applied. database:", dbFile);
}
