/** Run after migrations on a disposable database: exercise the application's real storage binding. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { it } from "node:test";
import { eq } from "drizzle-orm";
import { inviteDriverContract } from "../tests/invite-driver-contract.mjs";

const url = new URL(process.env.TEST_DB_URL || "invalid:");
assert.match(
  url.pathname,
  url.protocol === "file:"
    ? /^\/tmp\/suite_db_core_[a-z0-9_]+\.db$/
    : /^\/suite_db_core_[a-z0-9_]+$/,
);
const app = process.env.TEST_APP;
assert.ok(["homehub", "familee", "finapp", "fitapp"].includes(app));
process.env.DATABASE_URL = url.href;
const dialect = url.protocol === "file:" ? "sqlite" : url.protocol === "mysql:" ? "mysql" : "pg";
const schema = await import(`../src/db/schema-${dialect}/index.ts`);
let db, close;
if (dialect === "sqlite") {
  const { default: Database } = await import("better-sqlite3");
  const { drizzle } = await import("drizzle-orm/better-sqlite3");
  const sqlite = new Database(url.pathname, { fileMustExist: true });
  sqlite.pragma("foreign_keys = ON");
  db = drizzle(sqlite);
  close = async () => sqlite.close();
} else if (dialect === "mysql") {
  const { createPool } = await import("mysql2/promise");
  const { drizzle } = await import("drizzle-orm/mysql2");
  const pool = createPool(url.href);
  db = drizzle(pool);
  close = () => pool.end();
} else if (app === "familee") {
  const { default: postgres } = await import("postgres");
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const client = postgres(url.href);
  db = drizzle(client);
  close = () => client.end();
} else {
  const { Pool } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString: url.href });
  db = drizzle(pool);
  close = () => pool.end();
}
const globalKey = "suiteDbCoreAdapterFixture";
globalThis[globalKey] = { db, schema, dialect };
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (
      (context.parentURL?.endsWith("/src/lib/db-lock.ts") ||
        context.parentURL?.endsWith("/src/db/helpers.ts")) &&
      (specifier === "@/db" ||
        specifier === "./index" ||
        specifier === "./index.ts" ||
        /\/db\/index\.ts$/.test(specifier))
    ) {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(`const f=globalThis.${globalKey}; export const db=f.db, schema=f.schema, dialect=f.dialect;`)}`,
      };
    }
    return next(specifier, context);
  },
});
it(`actual ${app} storage adapter on ${dialect}`, async (test) => {
  try {
    const table = app === "familee" ? schema.appLocks : schema.notificationState;
    const key = app === "familee" ? table.lockKey : table.stateKey;
    const token = app === "familee" ? table.token : table.valueJson;
    const resource = "suite-db-core-adapter";
    const storedKey = app === "familee" ? resource : `lock:${resource}`;
    const { acquireDbLock } = await import("../src/lib/db-lock.ts");
    const { insertReturning, deleteReturning } = await import("../src/db/helpers.ts");
    await test.test("actual table, key namespace, ID and timestamp encoding", async () => {
      const release = await acquireDbLock(resource, 0);
      const [row] = await db.select().from(table).where(eq(key, storedKey));
      assert.ok(row);
      const stringTimestamps = app === "finapp" || app === "fitapp";
      assert.equal(typeof row.id, stringTimestamps ? "number" : "string");
      assert.equal(typeof row.updatedAt, stringTimestamps ? "string" : "object");
      await assert.rejects(acquireDbLock(resource, 0), /Resource is busy/);
      await release();
      assert.equal((await db.select().from(table).where(eq(key, storedKey))).length, 0);
    });
    await test.test(
      "stale app timestamp can be reclaimed without old release deleting successor",
      async () => {
        const old = await acquireDbLock(resource, 0);
        await db
          .update(table)
          .set({
            updatedAt: app === "finapp" || app === "fitapp" ? "2000-01-01 00:00:00" : new Date(0),
          })
          .where(eq(key, storedKey));
        const release = await acquireDbLock(resource, 0);
        await old();
        assert.equal((await db.select().from(table).where(eq(key, storedKey))).length, 1);
        await release();
      },
    );
    await test.test("actual helper ID strategy inserts and deletes a lock row", async () => {
      const values = {
        [key === table.lockKey ? "lockKey" : "stateKey"]: "helper-fixture",
        [token === table.token ? "token" : "valueJson"]: "fixture",
        updatedAt: app === "finapp" || app === "fitapp" ? "2000-01-01 00:00:00" : new Date(0),
      };
      if (app === "homehub") values.id = "suite-helper-explicit";
      const row = await insertReturning(table, values, table.id);
      assert.ok(row.id);
      if (app === "homehub") assert.equal(row.id, values.id);
      assert.equal(await deleteReturning(table, table.id, row.id, eq(key, "foreign")), undefined);
      assert.ok(await deleteReturning(table, table.id, row.id, eq(key, "helper-fixture")));
    });
    await test.test("invitation leases and cleanup on real application schemas", async (test) => {
      await inviteDriverContract(test, { db, schema, dialect, app, insertReturning });
    });
  } finally {
    hook.deregister();
    delete globalThis[globalKey];
    await close();
  }
});
