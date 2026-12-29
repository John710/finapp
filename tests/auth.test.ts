/**
 * FinApp — the auth core on a real temporary SQLite database: plugin-created
 * accounts, and the migrated-legacy shape (lowercase username, credential
 * account_id = the user id) that migration 0001 backfills. The migrated-user
 * case is the regression pin for the 2026-12-11 live incident, where both
 * backfills were wrong and nobody could sign in.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import { migrateTestDb } from "./helpers.ts";

let auth: typeof import("../src/lib/auth.ts").auth;
let createUserAccount: typeof import("../src/lib/auth.ts").createUserAccount;
let db: typeof import("../src/db/index.ts").db;
let schema: typeof import("../src/db/schema.ts").schema;
let insertReturning: typeof import("../src/db/helpers.ts").insertReturning;

before(async () => {
  await migrateTestDb();
  const authMod = await import("../src/lib/auth.ts");
  auth = authMod.auth;
  createUserAccount = authMod.createUserAccount;
  const dbMod = await import("../src/db/index.ts");
  db = dbMod.db;
  schema = (await import("../src/db/schema.ts")).schema;
  insertReturning = (await import("../src/db/helpers.ts")).insertReturning;
});

async function signIn(username: string, password: string) {
  return auth.api.signInUsername({
    body: { username, password },
    returnHeaders: true,
  });
}

describe("plugin-created accounts", () => {
  it("signs in with the exact and the lowercased username", async () => {
    const id = await createUserAccount({
      login: "Alice",
      email: "alice@example.com",
      password: "alice-password-123",
      role: "user",
    });
    const exact = await signIn("Alice", "alice-password-123");
    assert.equal(Number(exact.response.user.id), id);
    const lowered = await signIn("alice", "alice-password-123");
    assert.equal(Number(lowered.response.user.id), id);
  });

  it("rejects a wrong password with 401", async () => {
    await assert.rejects(signIn("alice", "wrong-password"), (err: unknown) => {
      const e = err as { status?: number | string; statusCode?: number };
      return e.statusCode === 401 || e.status === 401 || e.status === "UNAUTHORIZED";
    });
  });

  it("rejects a syntactically invalid username (422 at the plugin, mapped by the route)", async () => {
    await assert.rejects(signIn("no-such-user", "whatever-password"), (err: unknown) => {
      const e = err as {
        status?: number | string;
        statusCode?: number;
        body?: { message?: string };
      };
      return (
        e.status === 401 ||
        e.status === 422 ||
        e.statusCode === 401 ||
        e.statusCode === 422 ||
        e.body?.message === "Username is invalid" ||
        (err instanceof Error && err.message.includes("Username is invalid"))
      );
    });
  });
});

describe("migrated legacy accounts (migration 0001 shape)", () => {
  it("signs in a backfilled user whose hash came from the legacy column", async () => {
    const password = "legacy-password-123";
    const hash = await bcrypt.hash(password, 12);
    const user = await insertReturning(
      schema.users,
      {
        language: "en",
        baseCurrency: "USD",
        name: "LegacyBob",
        email: "user999@finapp.invalid",
        emailVerified: false,
        username: "legacybob", // lowercased by the backfill
        displayUsername: "LegacyBob",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      schema.users.id,
    );
    await insertReturning(
      schema.account,
      {
        accountId: String(user.id), // the user id as string — not the login
        providerId: "credential",
        userId: user.id,
        password: hash,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      schema.account.id,
    );
    const res = await signIn("LegacyBob", password);
    assert.equal(Number(res.response.user.id), user.id);
    const lowered = await signIn("legacybob", password);
    assert.equal(Number(lowered.response.user.id), user.id);
  });
});

describe("registration choke (databaseHooks)", () => {
  it("refuses a later account without an invite", async () => {
    await assert.rejects(
      createUserAccount({
        login: "gatecrash",
        email: "gatecrash@example.com",
        password: "gatecrash-password-1",
      }),
      (err: unknown) => {
        const e = err as { statusCode?: number; status?: number | string };
        return e.statusCode === 403 || e.status === 403 || e.status === "FORBIDDEN";
      },
    );
  });

  it("lets an invite through exactly once and consumes it", async () => {
    const code = "invite-code-for-tests";
    const expiresAt = new Date(Date.now() + 86400000).toISOString().slice(0, 19).replace("T", " ");
    await db.insert(schema.invites).values({ code, role: "user", expiresAt });
    const id = await createUserAccount({
      login: "invited",
      email: "invited@example.com",
      password: "invited-password-123",
      inviteCode: code,
    });
    assert.ok(id > 0);
    const [invite] = await db.select().from(schema.invites);
    assert.ok(invite?.usedAt, "invite is marked taken by the hook");
    await assert.rejects(
      createUserAccount({
        login: "seconduse",
        email: "seconduse@example.com",
        password: "seconduse-password-1",
        inviteCode: code,
      }),
    );
  });

  it("lets internal creation (admin-created users) through", async () => {
    const id = await createUserAccount({
      login: "adminmade",
      password: "adminmade-password-1",
      internalCreate: true,
    });
    assert.ok(id > 0);
  });
});
