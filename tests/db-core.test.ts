import { randomUUID } from "node:crypto";
import { it } from "node:test";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { dbCoreContract } from "./db-core-contract.mjs";

it("shared database core against real SQLite", async (test) => {
  const sqlite = new Database(":memory:");
  const objects = sqliteTable("core_objects", {
    id: integer().primaryKey({ autoIncrement: true }),
    owner: text().notNull(),
    title: text().notNull(),
  });
  const locks = sqliteTable("core_locks", {
    id: text().primaryKey(),
    key: text().unique().notNull(),
    token: text().notNull(),
    updated: integer().notNull(),
  });
  const uuidObjects = sqliteTable("core_uuid_objects", {
    objectId: text("object_id").primaryKey().$defaultFn(randomUUID),
    title: text().notNull(),
  });
  sqlite.exec(
    "CREATE TABLE core_objects(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, title TEXT NOT NULL); CREATE TABLE core_locks(id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, token TEXT NOT NULL, updated INTEGER NOT NULL)",
  );
  sqlite.exec("CREATE TABLE core_uuid_objects(object_id TEXT PRIMARY KEY, title TEXT NOT NULL)");
  try {
    await dbCoreContract(test, {
      db: drizzle(sqlite),
      dialect: "sqlite",
      objects,
      uuidObjects,
      locks,
    });
  } finally {
    sqlite.close();
  }
});
