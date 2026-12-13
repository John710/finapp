/** The same assertions run against real SQLite, PostgreSQL and optional MySQL drivers. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { createDbLease, DbLockBusyError } from "../src/lib/db-lease.ts";
import { createWriteHelpers } from "../src/lib/db-write.ts";
import {
  isCheckViolation,
  isForeignKeyViolation,
  isUniqueViolation,
} from "../src/lib/sql-errors.ts";
import { stateKey } from "../src/lib/state-key.ts";

export async function dbCoreContract(test, { db, dialect, objects, uuidObjects, locks }) {
  const writes = createWriteHelpers(db, dialect, "auto");
  await test.test(
    "UUID defaults and explicit IDs use the schema property, not the SQL column name",
    async () => {
      const uuidWrites = createWriteHelpers(db, dialect, "uuid");
      const generated = await uuidWrites.insertReturning(
        uuidObjects,
        { title: "generated" },
        uuidObjects.objectId,
      );
      assert.match(generated.objectId, /^[a-f0-9-]{36}$/);
      const explicit = await createWriteHelpers(db, dialect, "provided").insertReturning(
        uuidObjects,
        { objectId: "explicit-uuid", title: "explicit" },
        uuidObjects.objectId,
      );
      assert.equal(explicit.objectId, "explicit-uuid");
    },
  );
  await test.test("numeric generated ID and explicit ID survive insert/readback", async () => {
    const row = await writes.insertReturning(objects, { owner: "alice", title: "A" }, objects.id);
    assert.ok(Number(row.id) > 0);
    const explicit = await writes.insertReturning(
      objects,
      { id: 101, owner: "bob", title: "B" },
      objects.id,
    );
    assert.equal(Number(explicit.id), 101);
  });
  await test.test("ownership stays on writes and readback, including no-op updates", async () => {
    assert.equal(
      await writes.updateReturning(
        objects,
        objects.id,
        101,
        { title: "stolen" },
        eq(objects.owner, "alice"),
      ),
      undefined,
    );
    assert.equal(
      (
        await writes.updateReturning(
          objects,
          objects.id,
          101,
          { title: "B" },
          eq(objects.owner, "bob"),
        )
      )?.owner,
      "bob",
    );
    assert.equal(
      (
        await writes.updateReturning(
          objects,
          objects.id,
          101,
          { title: "updated" },
          eq(objects.owner, "bob"),
        )
      )?.title,
      "updated",
    );
    assert.equal(
      await writes.deleteReturning(objects, objects.id, 101, eq(objects.owner, "alice")),
      undefined,
    );
    assert.equal(
      (await writes.deleteReturning(objects, objects.id, 101, eq(objects.owner, "bob")))?.owner,
      "bob",
    );
    assert.equal(
      await writes.deleteReturning(objects, objects.id, 101, eq(objects.owner, "bob")),
      undefined,
    );
  });
  let time = 1_000;
  const adapter = {
    key: stateKey,
    isUniqueViolation,
    insert: (key, token, now) =>
      db.insert(locks).values({ id: randomUUID(), key, token, updated: now }),
    reclaim: (key, token, now, staleBefore) =>
      db
        .update(locks)
        .set({ token, updated: now })
        .where(and(eq(locks.key, key), lt(locks.updated, staleBefore))),
    async readToken(key) {
      const [row] = await db.select().from(locks).where(eq(locks.key, key));
      return row?.token;
    },
    touch: (key, token, now) =>
      db
        .update(locks)
        .set({ updated: now })
        .where(and(eq(locks.key, key), eq(locks.token, token))),
    remove: (key, token) => db.delete(locks).where(and(eq(locks.key, key), eq(locks.token, token))),
  };
  const lease = createDbLease(adapter, {
    now: () => time,
    sleep: async () => {
      time += 20;
    },
  });
  await test.test("contention times out without taking the active holder", async () => {
    const release = await lease.acquireDbLock("contended");
    await assert.rejects(lease.acquireDbLock("contended", 0), DbLockBusyError);
    await release();
    await (await lease.acquireDbLock("contended", 0))();
  });
  await test.test("stale takeover fences release by the previous token", async () => {
    const old = await lease.acquireDbLock("expired");
    time += 120_001;
    const successor = await lease.acquireDbLock("expired", 0);
    const token = await adapter.readToken("expired");
    await old();
    assert.equal(await adapter.readToken("expired"), token);
    await successor();
    assert.equal(await adapter.readToken("expired"), undefined);
  });
  await test.test("parallel contenders admit one winner", async () => {
    const results = await Promise.allSettled([
      lease.acquireDbLock("parallel", 0),
      lease.acquireDbLock("parallel", 0),
    ]);
    const winners = results.filter((result) => result.status === "fulfilled");
    assert.equal(winners.length, 1);
    await winners[0].value();
  });
  await test.test(
    "heartbeat refreshes the owned token and operation errors release it",
    async () => {
      let touches = 0;
      const live = createDbLease(
        {
          ...adapter,
          touch: (...args) => {
            touches++;
            return adapter.touch(...args);
          },
        },
        { heartbeatMs: 5 },
      );
      const release = await live.acquireDbLock("heartbeat");
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.ok(touches > 0);
      await release();
      await assert.rejects(
        live.withDbLock("operation", async () => {
          throw new Error("fixture");
        }),
        /fixture/,
      );
      assert.equal(await adapter.readToken("operation"), undefined);
    },
  );
  await test.test("long keys and wrapped cyclic error causes are deterministic", () => {
    assert.equal(stateKey("x".repeat(191)), "x".repeat(191));
    assert.match(stateKey("x".repeat(192)), /^sha256:[a-f0-9]{64}$/);
    const outer = { cause: { code: "23505" } };
    outer.cause.cause = outer;
    assert.equal(isUniqueViolation(outer), true);
    assert.equal(isForeignKeyViolation(outer), false);
    assert.equal(isUniqueViolation({ errno: 1062 }), true);
    assert.equal(isCheckViolation({ code: "23514" }), true);
    assert.equal(isForeignKeyViolation({ code: "23503" }), true);
  });
}
