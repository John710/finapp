/** Shared suite contract vectors for numeric/string IDs, fencing and safe rollback. */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import Database from "better-sqlite3";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { affectedRows } from "@/lib/db-result";
import {
  createInviteCreationGuard,
  createInviteLease,
  INVITE_LEASE_MS,
  unreferencedUserWhere,
} from "@/lib/invite-lease";

const columns = () => ({
  consumedAt: integer("consumed_at"),
  consumedBy: text("consumed_by"),
  expiresAt: integer("expires_at"),
  revokedAt: integer("revoked_at"),
  reservationToken: text("reservation_token"),
  reservedUntil: integer("reserved_until"),
});
const open: Database.Database[] = [];
afterEach(() => {
  for (const sqlite of open.splice(0)) sqlite.close();
});

function fixture(id: string | number) {
  const table = sqliteTable("leases", {
    id: typeof id === "number" ? integer().primaryKey() : text().primaryKey(),
    ...columns(),
  });
  const sqlite = new Database(":memory:");
  open.push(sqlite);
  sqlite.exec(
    `CREATE TABLE leases (id ${typeof id === "number" ? "INTEGER" : "TEXT"} PRIMARY KEY, consumed_at INTEGER, consumed_by TEXT, expires_at INTEGER, revoked_at INTEGER, reservation_token TEXT, reserved_until INTEGER)`,
  );
  sqlite.prepare("INSERT INTO leases (id) VALUES (?)").run(id);
  const db = drizzle(sqlite);
  let now = 1_000;
  const lease = createInviteLease<string | number, string | number>(
    {
      columns: table,
      time: (value) => value,
      update: (patch, where) =>
        db
          .update(table)
          .set({
            reservationToken: patch.reservationToken,
            reservedUntil: patch.reservedUntil,
            ...(patch.consumedAt === undefined ? {} : { consumedAt: patch.consumedAt }),
            ...(patch.consumedBy === undefined
              ? {}
              : { consumedBy: patch.consumedBy === null ? null : String(patch.consumedBy) }),
          })
          .where(where),
    },
    () => now,
  );
  return {
    lease,
    setTime: (value: number) => {
      now = value;
    },
    patch: async (value: Partial<typeof table.$inferInsert>) => {
      await db.update(table).set(value).where(eq(table.id, id));
    },
    row: () => sqlite.prepare("SELECT * FROM leases WHERE id=?").get(id) as Record<string, unknown>,
  };
}

for (const id of ["invite", 41]) {
  describe(`shared invite lease (${typeof id} ID)`, () => {
    it("uses a private UUID and exactly120s without consuming", async () => {
      const f = fixture(id),
        claim = await f.lease.reserve(id);
      assert.ok(claim);
      assert.match(claim.token, /^[0-9a-f-]{36}$/);
      assert.equal(claim.id, id);
      assert.equal(f.row().reserved_until, 1_000 + INVITE_LEASE_MS);
      assert.equal(f.row().consumed_at, null);
      assert.equal(await f.lease.reserve(id), null);
    });
    it("refuses expiry at or before now and revoked invitations", async () => {
      for (const patch of [{ expiresAt: 999 }, { expiresAt: 1_000 }, { revokedAt: 1 }]) {
        const f = fixture(id);
        await f.patch(patch);
        assert.equal(await f.lease.reserve(id), null);
      }
    });
    it("reclaims equal-deadline leases and malformed token-with-null-deadline leases", async () => {
      for (const deadline of [999, 1_000, null]) {
        const f = fixture(id);
        await f.patch({ reservationToken: "stale", reservedUntil: deadline });
        assert.ok(await f.lease.reserve(id));
      }
    });
    it("allows one parallel consumer and rejects stale commit/release", async () => {
      const f = fixture(id);
      const claims = (
        await Promise.all(Array.from({ length: 10 }, () => f.lease.reserve(id)))
      ).filter((claim) => claim !== null);
      assert.equal(claims.length, 1);
      const old = claims[0];
      assert.ok(old);
      f.setTime(1_000 + INVITE_LEASE_MS);
      const next = await f.lease.reserve(id);
      assert.ok(next);
      const row = f.row();
      assert.equal(await f.lease.release(old), false);
      assert.equal(await f.lease.commit(old, "old-user"), false);
      assert.deepEqual(f.row(), row);
      assert.equal(await f.lease.commit(next, 42), true);
      assert.equal(f.row().consumed_by, "42");
      assert.equal(f.row().reservation_token, null);
      assert.equal(await f.lease.reserve(id), null);
    });
    it("does not consume an expired or revoked invite after reservation", async () => {
      for (const patch of [{ expiresAt: 1_000 }, { revokedAt: 1 }]) {
        const f = fixture(id),
          claim = await f.lease.reserve(id);
        assert.ok(claim);
        await f.patch(patch);
        assert.equal(await f.lease.commit(claim, "user"), false);
        assert.equal(await f.lease.release(claim), true);
      }
    });
    it("keeps early consumption fenced until finalization", async () => {
      const f = fixture(id),
        claim = await f.lease.reserve(id);
      assert.ok(claim);
      assert.equal(await f.lease.commit(claim, "user", true), true);
      assert.equal(f.row().reservation_token, claim.token);
      assert.equal(await f.lease.release(claim), false);
      assert.equal(await f.lease.finalize(claim, "other"), false);
      assert.equal(await f.lease.finalize(claim, "user"), true);
      assert.equal(f.row().reservation_token, null);
      assert.equal(f.row().consumed_by, "user");
    });
    it("never reopens during FK-detached rollback and reopens only after DELETE success", async () => {
      const f = fixture(id),
        claim = await f.lease.reserve(id);
      assert.ok(claim);
      await f.lease.commit(claim, "fresh", true);
      assert.equal(
        await f.lease.rollbackCreated(claim, "other", async () => {
          throw new Error("must not delete");
        }),
        false,
      );
      assert.equal(
        await f.lease.rollbackCreated(claim, "fresh", async () => {
          assert.ok(f.row().consumed_at);
          assert.equal(f.row().consumed_by, null);
          assert.equal(await f.lease.reserve(id), null);
          return true;
        }),
        true,
      );
      assert.equal(f.row().consumed_at, null);
      assert.ok(await f.lease.reserve(id));
    });
    it("keeps consumed on failed or uncertain compensation", async () => {
      const f = fixture(id),
        claim = await f.lease.reserve(id);
      assert.ok(claim);
      await f.lease.commit(claim, "fresh", true);
      assert.equal(await f.lease.rollbackCreated(claim, "fresh", async () => false), false);
      assert.equal(f.row().consumed_by, "fresh");
      await assert.rejects(
        f.lease.rollbackCreated(claim, "fresh", async () => {
          throw new Error("outage");
        }),
        /outage/,
      );
      assert.ok(f.row().consumed_at);
      assert.equal(await f.lease.reserve(id), null);
    });
  });
}

function proofFixture() {
  const users = sqliteTable("users", { id: text().primaryKey(), email: text().notNull() });
  const receipts = sqliteTable("receipts", {
    ...columns(),
    id: text().primaryKey(),
    consumedBy: text("consumed_by").references(() => users.id),
    createdBy: text("created_by").references(() => users.id, { onDelete: "cascade" }),
  });
  const credentials = sqliteTable("credentials", {
    id: text().primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  });
  const sessions = sqliteTable("sessions", {
    id: text().primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  });
  const finances = sqliteTable("finances", {
    id: text().primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  });
  const schema = { users, receipts, credentials, sessions, finances };
  const sqlite = new Database(":memory:");
  open.push(sqlite);
  sqlite.pragma("foreign_keys = ON");
  sqlite.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL);
    CREATE TABLE receipts (id TEXT PRIMARY KEY, consumed_at INTEGER, consumed_by TEXT REFERENCES users(id), expires_at INTEGER, revoked_at INTEGER, reservation_token TEXT, reserved_until INTEGER, created_by TEXT REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE credentials (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE);
    CREATE TABLE finances (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id) ON DELETE CASCADE);
    INSERT INTO users VALUES ('owner','owner@example.com'),('fresh','fresh@example.com'),('winner','winner@example.com');
    INSERT INTO receipts(id,created_by) VALUES ('invite','owner');`);
  const db = drizzle(sqlite);
  let now = 1_000;
  const lease = createInviteLease<string, string>(
    {
      columns: receipts,
      time: (value) => value,
      update: (patch, where) => db.update(receipts).set(patch).where(where),
    },
    () => now,
  );
  const guard = createInviteCreationGuard(lease, {
    async matchesIdentity(userId, email) {
      return !!sqlite.prepare("SELECT id FROM users WHERE id=? AND email=?").get(userId, email);
    },
    async hasAuthority(userId) {
      return !!sqlite
        .prepare(
          "SELECT id FROM credentials WHERE user_id=? UNION ALL SELECT id FROM sessions WHERE user_id=?",
        )
        .get(userId, userId);
    },
    async discard(userId, email) {
      return (
        affectedRows(
          await db
            .delete(users)
            .where(
              and(
                eq(users.email, email),
                unreferencedUserWhere(users.id, userId, schema, "sqlite"),
              ),
            ),
        ) > 0
      );
    },
  });
  return {
    sqlite,
    lease,
    guard,
    setTime: (value: number) => {
      now = value;
    },
    receipt: () =>
      sqlite.prepare("SELECT * FROM receipts WHERE id='invite'").get() as Record<string, unknown>,
  };
}

describe("shared fresh-account compensation", () => {
  it("removes a stalled fresh insert after successor consumption without touching its receipt", async () => {
    const f = proofFixture(),
      old = await f.lease.reserve("invite");
    assert.ok(old);
    f.setTime(1_000 + INVITE_LEASE_MS);
    const next = await f.lease.reserve("invite");
    assert.ok(next);
    assert.equal(await f.lease.commit(next, "winner"), true);
    const receipt = f.receipt();
    assert.equal(
      await f.guard.fence({ claim: old, identity: "fresh@example.com" }, "fresh"),
      false,
    );
    assert.equal(f.sqlite.prepare("SELECT id FROM users WHERE id='fresh'").get(), undefined);
    assert.ok(f.sqlite.prepare("SELECT id FROM users WHERE id='owner'").get());
    assert.deepEqual(f.receipt(), receipt);
  });
  it("never deletes an existing user whose identity differs from this INSERT", async () => {
    const f = proofFixture(),
      claim = await f.lease.reserve("invite");
    assert.ok(claim);
    assert.equal(await f.guard.fence({ claim, identity: "fresh@example.com" }, "owner"), false);
    assert.ok(f.sqlite.prepare("SELECT id FROM users WHERE id='owner'").get());
  });
  it("detaches only its own restrictive FK receipt and permits a retry after clean deletion", async () => {
    const f = proofFixture(),
      claim = await f.lease.reserve("invite");
    assert.ok(claim);
    const state = { claim, identity: "fresh@example.com" };
    assert.equal(await f.guard.fence(state, "fresh"), true);
    assert.equal(await f.guard.settle(state), false);
    assert.equal(f.sqlite.prepare("SELECT id FROM users WHERE id='fresh'").get(), undefined);
    assert.equal(f.receipt().consumed_at, null);
    assert.ok(await f.lease.reserve("invite"));
  });
  for (const reference of ["credentials", "sessions", "finances", "createdBy", "usedBy"]) {
    it(`preserves the new user and consumption when ${reference} references exist`, async () => {
      const f = proofFixture(),
        claim = await f.lease.reserve("invite");
      assert.ok(claim);
      const state = { claim, identity: "fresh@example.com" };
      await f.guard.fence(state, "fresh");
      if (reference === "createdBy")
        f.sqlite.exec("INSERT INTO receipts(id,created_by) VALUES ('other','fresh')");
      else if (reference === "usedBy")
        f.sqlite.exec(
          "INSERT INTO receipts(id,created_by,consumed_by,consumed_at) VALUES ('other','owner','fresh',1000)",
        );
      else f.sqlite.exec(`INSERT INTO ${reference} VALUES ('protected','fresh')`);
      await f.guard.settle(state);
      assert.ok(f.sqlite.prepare("SELECT id FROM users WHERE id='fresh'").get());
      assert.ok(f.receipt().consumed_at);
      assert.equal(f.receipt().consumed_by, "fresh");
      assert.equal(await f.lease.reserve("invite"), null);
    });
  }
});
