/** Exercise MySQL's update/readback path against two users without a production database. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { it } from "node:test";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { drizzle } from "drizzle-orm/mysql-proxy";

it("keeps MySQL ownership checks and reports actual write outcomes", async (test) => {
  const sqlite = new Database(":memory:");
  sqlite.exec("CREATE TABLE objects (id TEXT PRIMARY KEY, user_id TEXT, title TEXT)");
  sqlite.exec("INSERT INTO objects VALUES ('owned', 'alice', 'A'), ('foreign', 'bob', 'B')");
  const objects = mysqlTable("objects", {
    id: varchar("id", { length: 64 }).primaryKey(),
    userId: varchar("user_id", { length: 64 }),
    title: varchar("title", { length: 191 }),
  });
  let skipUpdate = false;
  let raceDelete = false;
  const driver = drizzle(async (sql, params, method) => {
    const statement = sqlite.prepare(sql);
    if (method === "all") return { rows: statement.raw().all(...params) };
    if (skipUpdate && /^update /i.test(sql)) return { rows: [{ affectedRows: 0 }] };
    if (raceDelete && /^delete /i.test(sql))
      sqlite.prepare("DELETE FROM objects WHERE id='owned'").run();
    const result = statement.run(...params);
    return { rows: [{ insertId: Number(result.lastInsertRowid), affectedRows: result.changes }] };
  });
  const key = "homehub-test-mysql-driver";
  Object.assign(globalThis, { [key]: driver });
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "./index.ts" && context.parentURL?.endsWith("/src/lib/db/helpers.ts")) {
        return {
          url: `data:text/javascript,${encodeURIComponent(`export const dialect = "mysql"; export const db = globalThis[${JSON.stringify(key)}];`)}`,
          shortCircuit: true,
        };
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const { updateReturning, deleteReturning } = await import("@/lib/db/helpers");
    assert.equal(
      await updateReturning(
        objects,
        objects.id,
        "foreign",
        { title: "changed" },
        eq(objects.userId, "alice"),
      ),
      undefined,
    );
    const owned = await updateReturning(
      objects,
      objects.id,
      "owned",
      { title: "updated" },
      eq(objects.userId, "alice"),
    );
    assert.equal(owned?.title, "updated");
    assert.deepEqual(sqlite.prepare("SELECT title FROM objects WHERE id = 'foreign'").get(), {
      title: "B",
    });
    await test.test(
      "a zero-row update never reports an existing selected row as success",
      async () => {
        skipUpdate = true;
        assert.equal(
          await updateReturning(
            objects,
            objects.id,
            "owned",
            { title: "lost" },
            eq(objects.userId, "alice"),
          ),
          undefined,
        );
        skipUpdate = false;
        assert.deepEqual(sqlite.prepare("SELECT title FROM objects WHERE id='owned'").get(), {
          title: "updated",
        });
      },
    );
    await test.test("a delete lost after the preliminary read returns undefined", async () => {
      raceDelete = true;
      assert.equal(
        await deleteReturning(objects, objects.id, "owned", eq(objects.userId, "alice")),
        undefined,
      );
      raceDelete = false;
    });
    await test.test(
      "an actual conditional delete returns only the deleted owner's row",
      async () => {
        assert.equal(
          await deleteReturning(objects, objects.id, "foreign", eq(objects.userId, "alice")),
          undefined,
        );
        const deleted = await deleteReturning(
          objects,
          objects.id,
          "foreign",
          eq(objects.userId, "bob"),
        );
        assert.equal(deleted?.userId, "bob");
        assert.equal(sqlite.prepare("SELECT * FROM objects WHERE id='foreign'").get(), undefined);
      },
    );
  } finally {
    hook.deregister();
    Reflect.deleteProperty(globalThis, key);
    sqlite.close();
  }
});
