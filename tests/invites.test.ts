/** Invite leases and real auth HTTP failures on an isolated SQLite database. */
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { NextRequest } from "next/server";
import { migrateTestDb } from "./helpers.ts";
import { pauseInsert } from "./invite-pause.mjs";

const directory = process.env.DATA_DIR;
assert.ok(directory, "The suite unit preload owns the fixture directory");
const origin = "https://finapp.example";
process.env.BETTER_AUTH_SECRET = "invite-test-secret-0123456789abcdef";
process.env.ENCRYPTION_KEY = "ab".repeat(32);
process.env.BETTER_AUTH_URL = origin;
process.env.TRUSTED_ORIGINS = "";
process.env.TRUSTED_PROXIES = "192.0.2.254";
process.env.OIDC_ISSUER = "";
process.env.OIDC_CLIENT_ID = "";
process.env.OIDC_CLIENT_SECRET = "";

let db: typeof import("../src/db/index.ts").db;
let schema: typeof import("../src/db/schema.ts").schema;
let createUserAccount: typeof import("../src/lib/auth.ts").createUserAccount;
let authPost: typeof import("../src/app/api/auth/[...all]/route.ts").POST;
let invites: typeof import("../src/lib/server/invites.ts");
let sqlite: Database.Database;
after(() => sqlite?.close());
let ownerId: number;
let client = 0;

function signup(login: string, code: string, cookie = false) {
  return authPost(
    new NextRequest(`${origin}/api/auth/sign-up/email`, {
      method: "POST",
      headers: {
        origin,
        host: "finapp.example",
        "content-type": "application/json",
        // Separate synthetic clients exercise the gate without exhausting signup's rate limit.
        "x-forwarded-for": `192.0.2.${++client}`,
        ...(cookie
          ? { cookie: `finapp_oidc_invite=${encodeURIComponent(code)}` }
          : { "x-finapp-invite": code }),
      },
      body: JSON.stringify({
        username: login,
        name: login,
        email: `${login}@example.com`,
        password: "fixture-password-123",
      }),
    }),
  );
}

async function insertInvite(code: string, patch: Partial<typeof schema.invites.$inferInsert> = {}) {
  await db.insert(schema.invites).values({ code, ...patch });
  const [row] = await db.select().from(schema.invites).where(eq(schema.invites.code, code));
  assert.ok(row);
  return row;
}

async function readInvite(id: number) {
  const [row] = await db.select().from(schema.invites).where(eq(schema.invites.id, id));
  assert.ok(row);
  return row;
}

async function user(login: string) {
  const [row] = await db.select().from(schema.users).where(eq(schema.users.username, login));
  return row;
}

before(async () => {
  await migrateTestDb();
  ({ db } = await import("../src/db/index.ts"));
  ({ schema } = await import("../src/db/schema.ts"));
  ({ createUserAccount } = await import("../src/lib/auth.ts"));
  ({ POST: authPost } = await import("../src/app/api/auth/[...all]/route.ts"));
  invites = await import("../src/lib/server/invites.ts");
  ownerId = await createUserAccount({
    login: "leaseowner",
    password: "fixture-password-123",
    internalCreate: true,
    role: "admin",
  });
  sqlite = new Database(path.join(directory, "test.db"));
});

describe("invitation reservation lifecycle", () => {
  it("reserves for two minutes without consuming, and blocks another active claim", async () => {
    const row = await insertInvite("active-lease");
    const before = Date.now();
    const claim = await invites.reserveInvite(row.id);
    assert.ok(claim);
    const reserved = await readInvite(row.id);
    assert.equal(reserved.reservationToken, claim.token);
    const expiry = Date.parse(`${reserved.reservedUntil?.replace(" ", "T")}Z`);
    assert.ok(expiry >= before + 119_000 && expiry <= Date.now() + 120_000);
    assert.equal(reserved.usedAt, null);
    assert.equal(reserved.usedBy, null);
    assert.equal(await invites.reserveInvite(row.id), null);
    await invites.releaseInvite(claim);
    assert.equal((await readInvite(row.id)).reservationToken, null);
  });

  it("reclaims expired leases; stale release and commit cannot touch the new owner", async () => {
    const row = await insertInvite("reclaimed");
    const stale = await invites.reserveInvite(row.id);
    assert.ok(stale);
    await db
      .update(schema.invites)
      .set({ reservedUntil: "2000-01-01 00:00:00" })
      .where(eq(schema.invites.id, row.id));
    const current = await invites.reserveInvite(row.id);
    assert.ok(current);
    assert.notEqual(current.token, stale.token);
    const reserved = await readInvite(row.id);
    await invites.releaseInvite(stale);
    assert.deepEqual(await readInvite(row.id), reserved);
    await invites.commitInvite(stale, ownerId);
    assert.deepEqual(await readInvite(row.id), reserved);
    await invites.commitInvite(current, ownerId);
    const committed = await readInvite(row.id);
    assert.ok(committed.usedAt);
    assert.equal(committed.usedBy, ownerId);
    assert.equal(committed.reservationToken, null);
    assert.equal(committed.reservedUntil, null);
    await invites.releaseInvite(stale);
    await invites.commitInvite(stale, ownerId);
    assert.deepEqual(await readInvite(row.id), committed);
    assert.equal(await invites.reserveInvite(row.id), null);
  });

  it("expired invitations cannot be claimed even when their lease expired", async () => {
    const row = await insertInvite("expired-with-lease", {
      expiresAt: "2000-01-01 00:00:00",
      reservationToken: "old-owner",
      reservedUntil: "2000-01-01 00:00:00",
    });
    assert.equal(await invites.reserveInvite(row.id), null);
    assert.deepEqual(await readInvite(row.id), row);
    assert.equal(await invites.usableInvite(row.code), null);
  });

  it("rechecks expiry at reservation, including fractional seconds", async () => {
    const row = await insertInvite("expired-after-preflight");
    assert.ok(await invites.usableInvite(row.code));
    const expired = new Date(Date.now() - 1).toISOString().slice(0, -1).replace("T", " ");
    await db
      .update(schema.invites)
      .set({ expiresAt: expired })
      .where(eq(schema.invites.id, row.id));
    assert.equal(await invites.reserveInvite(row.id), null);
  });

  it("gives exactly one winner to parallel reservation attempts", async () => {
    const row = await insertInvite("parallel-reservations");
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => invites.reserveInvite(row.id)),
    );
    const winners = claims.filter((claim) => claim !== null);
    assert.equal(winners.length, 1);
    await invites.releaseInvite(winners[0]);
    const retry = await invites.reserveInvite(row.id);
    assert.ok(retry);
    assert.notEqual(retry.token, winners[0].token);
    await invites.releaseInvite(retry);
  });
});

describe("real HTTP account-creation failures", () => {
  it("fences a resumed stale INSERT before credentials and preserves the successor", async () => {
    const row = await insertInvite("stalled-http");
    const pause = pauseInsert(
      db,
      schema.users,
      (record: { username?: string }) => record.username === "stalledold",
    );
    const old = signup("stalledold", row.code);
    try {
      await pause.waiting;
      await db
        .update(schema.invites)
        .set({ reservedUntil: "2000-01-01 00:00:00" })
        .where(eq(schema.invites.id, row.id));
      assert.equal((await signup("stalledwinner", row.code)).status, 200);
      const winner = await user("stalledwinner");
      assert.ok(winner);
      const receipt = await readInvite(row.id);
      pause.resume();
      assert.equal((await old).status, 403);
      assert.equal(await user("stalledold"), undefined);
      assert.deepEqual(await readInvite(row.id), receipt);
      assert.equal(receipt.usedBy, winner.id);
      const orphans = sqlite
        .prepare(
          "SELECT count(*) AS n FROM account a LEFT JOIN users u ON u.id=a.user_id WHERE u.id IS NULL UNION ALL SELECT count(*) FROM session s LEFT JOIN users u ON u.id=s.user_id WHERE u.id IS NULL",
        )
        .all() as { n: number }[];
      assert.deepEqual(
        orphans.map((entry) => entry.n),
        [0, 0],
      );
    } finally {
      pause.resume();
      pause.restore();
    }
  });

  it("undoes early consumption after credential INSERT failure and accepts retry", async () => {
    const row = await insertInvite("credential-failure");
    sqlite.exec(
      "CREATE TRIGGER fail_credential BEFORE INSERT ON account BEGIN SELECT RAISE(ABORT, 'fixture credential failure'); END;",
    );
    try {
      assert.equal((await signup("credentialretry", row.code)).status, 500);
      assert.equal(await user("credentialretry"), undefined);
      const released = await readInvite(row.id);
      assert.equal(released.usedAt, null);
      assert.equal(released.usedBy, null);
      assert.equal(released.reservationToken, null);
    } finally {
      sqlite.exec("DROP TRIGGER fail_credential;");
    }
    assert.equal((await signup("credentialretry", row.code)).status, 200);
  });
  for (const cookie of [false, true]) {
    it(`releases a failed user insert and accepts retry with ${cookie ? "OIDC cookie" : "invite header"}`, async () => {
      const code = cookie ? "retry-cookie" : "retry-header";
      const login = cookie ? "retrycookie" : "retryheader";
      const row = await insertInvite(code, { role: "admin" });
      sqlite.exec(
        `CREATE TRIGGER fail_user_insert BEFORE INSERT ON users WHEN NEW.username = '${login}' BEGIN SELECT RAISE(ABORT, 'fixture user insert failure'); END;`,
      );
      try {
        const failed = await signup(login, code, cookie);
        assert.equal(failed.status, 422);
        assert.equal((await failed.json()).code, "FAILED_TO_CREATE_USER");
        assert.equal(await user(login), undefined);
        const released = await readInvite(row.id);
        assert.equal(released.usedAt, null);
        assert.equal(released.usedBy, null);
        assert.equal(released.reservationToken, null);
        assert.equal(released.reservedUntil, null);
      } finally {
        sqlite.exec("DROP TRIGGER fail_user_insert;");
      }
      const retry = await signup(login, code, cookie);
      assert.equal(retry.status, 200);
      const created = await user(login);
      assert.ok(created);
      assert.equal(created.role, "admin");
      const committed = await readInvite(row.id);
      assert.ok(committed.usedAt);
      assert.equal(committed.usedBy, created.id);
      assert.equal(committed.reservationToken, null);
      assert.equal(committed.reservedUntil, null);
      assert.equal((await signup(`${login}again`, code, cookie)).status, 403);
    });
  }

  it("an early duplicate-name failure leaves the invitation available", async () => {
    const row = await insertInvite("duplicate-retry");
    const failed = await signup("leaseowner", row.code);
    assert.ok(failed.status >= 400 && failed.status < 500);
    assert.deepEqual(await readInvite(row.id), row);
    assert.equal((await signup("duplicateretry", row.code)).status, 200);
    assert.equal((await readInvite(row.id)).usedBy, (await user("duplicateretry"))?.id);
  });

  it("parallel signups create one account per invite", async () => {
    const row = await insertInvite("parallel-http");
    const responses = await Promise.all([
      signup("parallelone", row.code),
      signup("paralleltwo", row.code),
    ]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 403]);
    const created = await Promise.all([user("parallelone"), user("paralleltwo")]);
    const winners = created.filter((entry) => entry !== undefined);
    assert.equal(winners.length, 1);
    const committed = await readInvite(row.id);
    assert.equal(committed.usedBy, winners[0].id);
    assert.ok(committed.usedAt);
    assert.equal(committed.reservationToken, null);
  });

  it("a late session failure keeps the invitation consumed for the existing account", async () => {
    const row = await insertInvite("late-session-failure");
    sqlite.exec(
      "CREATE TRIGGER fail_session_insert BEFORE INSERT ON session BEGIN SELECT RAISE(ABORT, 'fixture session insert failure'); END;",
    );
    try {
      assert.equal((await signup("sessionfailed", row.code)).status, 500);
      const created = await user("sessionfailed");
      assert.ok(created);
      const committed = await readInvite(row.id);
      assert.equal(committed.usedBy, created.id);
      assert.ok(committed.usedAt);
      assert.equal(committed.reservationToken, null);
    } finally {
      sqlite.exec("DROP TRIGGER fail_session_insert;");
    }
    assert.equal((await signup("sessionretry", row.code)).status, 403);
  });

  it("the invite route also allows a retry after a failed user insert", async () => {
    const row = await insertInvite("route-failure-retry");
    const { POST: accept } = await import("../src/app/api/v1/invite/[code]/route.ts");
    const call = () =>
      accept(
        new NextRequest(`${origin}/api/v1/invite/${row.code}`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": `192.0.2.${++client}` },
          body: JSON.stringify({
            login: "routeretry",
            email: "routeretry@example.com",
            password: "fixture-password-123",
            language: "en",
          }),
        }),
        { params: Promise.resolve({ code: row.code }) },
      );
    sqlite.exec(
      "CREATE TRIGGER fail_route_insert BEFORE INSERT ON users WHEN NEW.username = 'routeretry' BEGIN SELECT RAISE(ABORT, 'fixture user insert failure'); END;",
    );
    try {
      assert.equal((await call()).status, 409);
      assert.equal((await readInvite(row.id)).reservationToken, null);
      assert.equal((await readInvite(row.id)).usedAt, null);
    } finally {
      sqlite.exec("DROP TRIGGER fail_route_insert;");
    }
    assert.equal((await call()).status, 200);
    assert.equal((await readInvite(row.id)).usedBy, (await user("routeretry"))?.id);
  });
});

describe("invite schema upgrade", () => {
  it("preserves used/unused invitations and user IDs when upgrading through 0006", () => {
    const folder = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../src/db/migrations-sqlite",
    );
    const baseline = mkdtempSync(path.join(directory, "invite-baseline-"));
    const journal = JSON.parse(readFileSync(path.join(folder, "meta/_journal.json"), "utf8"));
    journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx < 6);
    // The migrator only reads the journal and SQL, not the snapshot files.
    const meta = path.join(baseline, "meta");
    mkdirSync(meta);
    writeFileSync(path.join(meta, "_journal.json"), JSON.stringify(journal));
    for (const entry of journal.entries)
      copyFileSync(path.join(folder, `${entry.tag}.sql`), path.join(baseline, `${entry.tag}.sql`));
    const connection = new Database(path.join(baseline, "upgrade.db"));
    try {
      connection.pragma("foreign_keys = ON");
      const database = drizzle(connection);
      migrate(database, { migrationsFolder: baseline });
      connection.exec(
        "INSERT INTO users (id, name, email, username) VALUES (41, 'Existing', 'existing@example.com', 'existing'); INSERT INTO invites (code, role, used_at, used_by) VALUES ('old-used', 'admin', '2026-01-01 00:00:00', 41); INSERT INTO invites (code, role) VALUES ('old-unused', 'user');",
      );
      connection.exec(
        "INSERT INTO api_tokens (user_id, name, token_hash) VALUES (41, 'Existing key', 'fixture-hash');",
      );
      const original = connection
        .prepare("SELECT id, code, role, used_at, used_by FROM invites ORDER BY id")
        .all();
      migrate(database, { migrationsFolder: folder });
      migrate(database, { migrationsFolder: folder });
      assert.deepEqual(
        connection
          .prepare("SELECT id, code, role, used_at, used_by FROM invites ORDER BY id")
          .all(),
        original,
      );
      assert.equal((connection.prepare("SELECT id FROM users").get() as { id: number }).id, 41);
      assert.deepEqual(connection.prepare("SELECT token_hash, last4 FROM api_tokens").get(), {
        token_hash: "fixture-hash",
        last4: null,
      });
      const leases = connection
        .prepare("SELECT reservation_token, reserved_until FROM invites")
        .all();
      assert.deepEqual(leases, [
        { reservation_token: null, reserved_until: null },
        { reservation_token: null, reserved_until: null },
      ]);
    } finally {
      connection.close();
    }
  });
});
