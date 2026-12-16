/** Optional real-driver contract; refuses databases outside the disposable fixture namespace. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "node:test";
import { dbCoreContract } from "../tests/db-core-contract.mjs";

const url = new URL(process.env.TEST_DB_URL || "invalid:");
assert.match(
  url.pathname,
  /^\/suite_db_core_[a-z0-9_]+$/,
  "A disposable suite_db_core_* database is required",
);
let db, objects, uuidObjects, locks, close, execute;
const dialect = url.protocol === "mysql:" ? "mysql" : "pg";
if (dialect === "mysql") {
  const { mysqlTable, int, varchar, bigint } = await import("drizzle-orm/mysql-core");
  const { createPool } = await import("mysql2/promise");
  const { drizzle } = await import("drizzle-orm/mysql2");
  const pool = createPool(url.href);
  const [tables] = await pool.query("SHOW TABLES");
  assert.equal(tables.length, 0, "Refusing a nonempty MySQL database");
  db = drizzle(pool);
  execute = (sql) => pool.query(sql);
  close = () => pool.end();
  objects = mysqlTable("core_objects", {
    id: int().autoincrement().primaryKey(),
    owner: varchar({ length: 191 }).notNull(),
    title: varchar({ length: 191 }).notNull(),
  });
  uuidObjects = mysqlTable("core_uuid_objects", {
    objectId: varchar("object_id", { length: 191 }).primaryKey().$defaultFn(randomUUID),
    title: varchar({ length: 191 }).notNull(),
  });
  await execute(
    "CREATE TABLE core_uuid_objects(object_id VARCHAR(191) PRIMARY KEY, title VARCHAR(191) NOT NULL)",
  );
  locks = mysqlTable("core_locks", {
    id: varchar({ length: 191 }).primaryKey(),
    key: varchar({ length: 191 }).unique().notNull(),
    token: varchar({ length: 191 }).notNull(),
    updated: bigint({ mode: "number" }).notNull(),
  });
  await execute(
    "CREATE TABLE core_objects(id INTEGER PRIMARY KEY AUTO_INCREMENT, owner VARCHAR(191) NOT NULL, title VARCHAR(191) NOT NULL)",
  );
  await execute(
    "CREATE TABLE core_locks(id VARCHAR(191) PRIMARY KEY, `key` VARCHAR(191) UNIQUE NOT NULL, token VARCHAR(191) NOT NULL, updated BIGINT NOT NULL)",
  );
} else {
  const { pgTable, serial, text, bigint } = await import("drizzle-orm/pg-core");
  if (process.env.TEST_PG_DRIVER === "postgres-js") {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url.href);
    db = drizzle(client);
    execute = (sql) => client.unsafe(sql);
    close = () => client.end();
  } else {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({ connectionString: url.href });
    db = drizzle(pool);
    execute = (sql) => pool.query(sql);
    close = () => pool.end();
  }
  const tables = await execute("SELECT tablename FROM pg_tables WHERE schemaname='public'");
  assert.equal((tables.rows ?? tables).length, 0, "Refusing a nonempty PostgreSQL database");
  objects = pgTable("core_objects", {
    id: serial().primaryKey(),
    owner: text().notNull(),
    title: text().notNull(),
  });
  uuidObjects = pgTable("core_uuid_objects", {
    objectId: text("object_id").primaryKey().$defaultFn(randomUUID),
    title: text().notNull(),
  });
  await execute("CREATE TABLE core_uuid_objects(object_id TEXT PRIMARY KEY, title TEXT NOT NULL)");
  locks = pgTable("core_locks", {
    id: text().primaryKey(),
    key: text().unique().notNull(),
    token: text().notNull(),
    updated: bigint({ mode: "number" }).notNull(),
  });
  await execute(
    "CREATE TABLE core_objects(id SERIAL PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL)",
  );
  await execute(
    'CREATE TABLE core_locks(id TEXT PRIMARY KEY, "key" TEXT UNIQUE NOT NULL, token TEXT NOT NULL, updated BIGINT NOT NULL)',
  );
}
it(`shared database core against real ${dialect} (${process.env.TEST_PG_DRIVER || "default driver"})`, async (test) => {
  try {
    await dbCoreContract(test, { db, dialect, objects, uuidObjects, locks });
  } finally {
    await close();
  }
});
