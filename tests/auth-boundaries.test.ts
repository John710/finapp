/** Real HTTP/auth/proxy boundaries, using only this process's temporary SQLite DB. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { migrateTestDb } from "./helpers.ts";

const origin = "https://finapp.example";
process.env.BETTER_AUTH_SECRET = "boundary-test-secret-0123456789abcdef";
process.env.ENCRYPTION_KEY = "ab".repeat(32);
process.env.BETTER_AUTH_URL = origin;
process.env.TRUSTED_ORIGINS = "https://trusted.example";
process.env.TRUSTED_PROXIES = "192.0.2.254";
process.env.OIDC_ISSUER = "";
process.env.OIDC_CLIENT_ID = "";
process.env.OIDC_CLIENT_SECRET = "";

let auth: typeof import("../src/lib/auth.ts").auth;
let createUserAccount: typeof import("../src/lib/auth.ts").createUserAccount;
let db: typeof import("../src/db/index.ts").db;
let schema: typeof import("../src/db/schema.ts").schema;
let authPost: typeof import("../src/app/api/auth/[...all]/route.ts").POST;
let proxy: typeof import("../src/proxy.ts").default;
let resolveUser: typeof import("../src/lib/session.ts").resolveUser;
let rejectUntrustedMutation: typeof import("../src/lib/server/mutation-origin.ts").rejectUntrustedMutation;
let adminId: number;
let tokenOwnerId: number;
let sessionCookie: string;
const token = "ab".repeat(32);
let requestSequence = 0;

function request(route: string, headers: HeadersInit = {}, body?: unknown, method = "POST") {
  return new NextRequest(`${origin}${route}`, {
    method,
    // Independent synthetic clients keep endpoint rate limits from masking the
    // registration policy under test; the real rate limiter stays enabled.
    headers: {
      host: "finapp.example",
      "content-type": "application/json",
      "x-forwarded-for": `192.0.2.${++requestSequence}`,
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function signup(login: string, headers: Record<string, string> = {}) {
  return authPost(
    request(
      "/api/auth/sign-up/email",
      { origin, ...headers },
      {
        username: login,
        name: login,
        email: `${login}@example.com`,
        password: "fixture-password-123",
      },
    ),
  );
}

async function assertClosed(response: Response) {
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "REGISTRATION_CLOSED");
}

function hostile(route = "/api/v1/accounts", authorization = "Bearer broken", method = "POST") {
  return request(
    route,
    { origin: "https://evil.example", authorization, cookie: sessionCookie },
    undefined,
    method,
  );
}

function assertContinues(response: Response) {
  assert.equal(response.headers.get("x-middleware-next"), "1");
}

before(async () => {
  await migrateTestDb();
  ({ auth, createUserAccount } = await import("../src/lib/auth.ts"));
  ({ db } = await import("../src/db/index.ts"));
  ({ schema } = await import("../src/db/schema.ts"));
  ({ POST: authPost } = await import("../src/app/api/auth/[...all]/route.ts"));
  ({ default: proxy } = await import("../src/proxy.ts"));
  ({ resolveUser } = await import("../src/lib/session.ts"));
  ({ rejectUntrustedMutation } = await import("../src/lib/server/mutation-origin.ts"));

  // Exercise the real setup route and its outer DB lock, not just the helper.
  const { POST: setup } = await import("../src/app/api/v1/setup/route.ts");
  for (const [login, password, code] of [
    ["Администратор", "fixture-password-123", "INVALID_LOGIN"],
    ["admin-name", "fixture-password-123", "INVALID_LOGIN"],
    ["a".repeat(31), "fixture-password-123", "INVALID_LOGIN"],
    ["boundaryadmin", "too-short", "PASSWORD_TOO_SHORT"],
    [123, "fixture-password-123", "INVALID_REQUEST"],
  ] as const) {
    const invalid = await setup(
      request(
        "/api/v1/setup",
        { origin },
        { login, email: "boundaryadmin@example.com", password, language: "ru" },
      ),
    );
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, code);
  }
  const missingEmail = await setup(
    request(
      "/api/v1/setup",
      { origin },
      {
        login: "boundaryadmin",
        password: "fixture-password-123",
      },
    ),
  );
  assert.equal(missingEmail.status, 400);
  assert.equal((await missingEmail.json()).error, "INVALID_EMAIL");
  assert.deepEqual(await db.select({ id: schema.users.id }).from(schema.users), []);
  const response = await setup(
    request(
      "/api/v1/setup",
      { origin },
      {
        login: "boundaryadmin",
        email: "BoundaryAdmin@Example.com",
        password: "fixture-password-123",
        language: "en",
      },
    ),
  );
  assert.equal(response.status, 200);
  const [admin] = await db.select().from(schema.users);
  assert.ok(admin);
  adminId = admin.id;
  assert.equal(admin.role, "admin");
  assert.equal(admin.email, "boundaryadmin@example.com");
  assert.equal(admin.bootstrapKey, "initial-admin");

  const login = await authPost(
    request(
      "/api/auth/sign-in/username",
      { origin },
      {
        username: "boundaryadmin",
        password: "fixture-password-123",
      },
    ),
  );
  assert.equal(login.status, 200);
  sessionCookie = login.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  assert.match(sessionCookie, /session_token=/);
  const { POST: loginRoute } = await import("../src/app/api/v1/auth/login/route.ts");
  const emailLogin = await loginRoute(
    request(
      "/api/v1/auth/login",
      { origin },
      {
        login: "boundaryadmin@example.com",
        password: "fixture-password-123",
      },
    ),
  );
  assert.equal(emailLogin.status, 200);
  tokenOwnerId = await createUserAccount({
    login: "tokenowner",
    password: "fixture-password-123",
    internalCreate: true,
  });
  await db.insert(schema.apiTokens).values({
    userId: tokenOwnerId,
    name: "boundary fixture",
    tokenHash: createHash("sha256").update(token).digest("hex"),
  });
});

describe("internal account-creation capability", () => {
  it("rejects forged internal headers through the real HTTP handler without DB changes", async () => {
    const users = await db.select().from(schema.users);
    const accounts = await db.select().from(schema.account);
    for (const [index, value] of ["admin-create", "true", "anything"].entries()) {
      await assertClosed(await signup(`forged${index}`, { "x-finapp-internal": value }));
    }
    assert.deepEqual(await db.select().from(schema.users), users);
    assert.deepEqual(await db.select().from(schema.account), accounts);
  });

  it("preserves authenticated admin creation", async () => {
    const { POST: create } = await import("../src/app/api/v1/admin/users/route.ts");
    const response = await create(
      request(
        "/api/v1/admin/users",
        { origin, cookie: sessionCookie },
        {
          login: "adminmade",
          email: "adminmade@example.com",
          password: "fixture-password-123",
          role: "user",
        },
      ),
    );
    assert.equal(response.status, 201);
    const user = await response.json();
    assert.equal(user.login, "adminmade");
    assert.equal(user.role, "user");
  });

  it("does not leak internal permission to concurrent external requests", async () => {
    const [internalId, external] = await Promise.all([
      createUserAccount({
        login: "parallelmade",
        password: "fixture-password-123",
        internalCreate: true,
      }),
      signup("parallelforged", { "x-finapp-internal": "admin-create" }),
    ]);
    assert.ok(internalId > 0);
    await assertClosed(external);
    await assertClosed(await signup("afterinternal"));
  });

  it("does not retain internal permission after a failed internal call", async () => {
    await assert.rejects(
      createUserAccount({
        login: "adminmade",
        password: "fixture-password-123",
        internalCreate: true,
      }),
    );
    await assertClosed(await signup("afterfailure", { "x-finapp-internal": "admin-create" }));
  });

  it("preserves invite-route creation and consumes its invite", async () => {
    const code = "boundary-route-invite";
    await db
      .insert(schema.invites)
      .values({ code, role: "user", email: "routeinvited@example.com" });
    const { GET: lookup, POST: accept } = await import("../src/app/api/v1/invite/[code]/route.ts");
    const params = { params: Promise.resolve({ code }) };
    const details = await lookup(
      request(`/api/v1/invite/${code}`, { origin }, undefined, "GET"),
      params,
    );
    assert.equal((await details.json()).email, "routeinvited@example.com");
    assert.equal(details.headers.get("cache-control"), "private, no-store");
    const mismatch = await accept(
      request(
        `/api/v1/invite/${code}`,
        { origin },
        {
          login: "routeinvited",
          email: "wrong@example.com",
          password: "fixture-password-123",
        },
      ),
      params,
    );
    assert.equal(mismatch.status, 403);
    const [available] = await db.select().from(schema.invites).where(eq(schema.invites.code, code));
    assert.equal(available?.usedAt, null);
    assert.equal(available?.reservationToken, null);
    const response = await accept(
      request(
        `/api/v1/invite/${code}`,
        { origin },
        {
          login: "routeinvited",
          email: "RouteInvited@example.com",
          password: "fixture-password-123",
        },
      ),
      { params: Promise.resolve({ code }) },
    );
    assert.equal(response.status, 200);
    const [invite] = await db.select().from(schema.invites).where(eq(schema.invites.code, code));
    assert.ok(invite?.usedAt);
    const reused = await accept(
      request(
        `/api/v1/invite/${code}`,
        { origin },
        {
          login: "routereused",
          email: "routereused@example.com",
          password: "fixture-password-123",
        },
      ),
      { params: Promise.resolve({ code }) },
    );
    assert.equal(reused.status, 404);
  });

  it("accepts and consumes the OIDC invite cookie at the shared creation hook", async () => {
    const code = "oidc/invite cookie";
    await db
      .insert(schema.invites)
      .values({ code, role: "admin", email: "cookieinvited@example.com" });
    const headers = {
      cookie: `finapp_oidc_invite=${encodeURIComponent(code)}`,
      "x-finapp-internal": "forged",
    };
    const mismatch = await signup("cookiewrong", headers);
    assert.equal(mismatch.status, 403);
    assert.equal((await mismatch.json()).code, "INVITATION_EMAIL_MISMATCH");
    const response = await signup("cookieinvited", headers);
    assert.equal(response.status, 200);
    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.username, "cookieinvited"));
    assert.equal(user?.role, "admin");
    const [invite] = await db.select().from(schema.invites).where(eq(schema.invites.code, code));
    assert.ok(invite?.usedAt);
    await assertClosed(await signup("cookiereused", headers));
  });

  it("refuses an expired invite cookie despite a forged internal header", async () => {
    await db
      .insert(schema.invites)
      .values({ code: "expired-cookie", expiresAt: "2000-01-01 00:00:00" });
    await assertClosed(
      await signup("expiredinvited", {
        cookie: "finapp_oidc_invite=expired-cookie",
        "x-finapp-internal": "admin-create",
      }),
    );
  });
});

describe("mutation origin follows the authenticated identity", () => {
  it("the default origin helper rejects even a real token header", () => {
    assert.equal(
      rejectUntrustedMutation(hostile("/api/v1/accounts", `Bearer ${token}`))?.status,
      403,
    );
  });

  for (const authorization of [
    "Bearer broken",
    "Bearer",
    "Basic arbitrary",
    `Bearer ${token.toUpperCase()}`,
    `Bearer  ${token}`,
  ]) {
    it(`keeps cookie identity and rejects hostile origin for ${authorization.slice(0, 16)}`, async () => {
      const req = hostile("/api/v1/accounts", authorization);
      const resolved = await resolveUser(req);
      assert.equal(resolved.user?.userId, adminId);
      assert.equal(resolved.user?.viaApiToken, false);
      assert.equal((await proxy(req)).status, 403);
    });
  }

  it("unknown well-formed tokens return 401 without falling back to cookies", async () => {
    const req = hostile("/api/v1/accounts", `Bearer ${"cd".repeat(32)}`);
    const resolved = await resolveUser(req);
    assert.equal(resolved.user, null);
    if (!resolved.user) assert.equal(resolved.response.status, 401);
    assert.equal((await proxy(req)).status, 401);
  });

  it("verified tokens use the token owner's identity and may mutate finance data", async () => {
    const req = hostile("/api/v1/accounts", `Bearer ${token}`);
    const resolved = await resolveUser(req);
    assert.equal(resolved.user?.userId, tokenOwnerId);
    assert.equal(resolved.user?.viaApiToken, true);
    assertContinues(await proxy(req));
  });

  for (const route of [
    "/api/v1/admin/users",
    "/api/v1/users/tokens",
    "/api/v1/users/change-password",
    "/api/v1/invites",
    "/api/v1/shares",
  ]) {
    it(`retains token restrictions on ${route}`, async () => {
      const response = await proxy(hostile(route, `Bearer ${token}`));
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error, "API_TOKEN_FORBIDDEN");
    });
  }

  for (const [route, method] of [
    ["/api/v1/auth/login", "POST"],
    ["/api/v1/auth/refresh", "POST"],
    ["/api/v1/users/logout", "POST"],
    ["/api/v1/setup", "POST"],
    ["/api/v1/invite/code", "POST"],
    ["/api/v1/users/logout/", "POST"],
    ["/api/v1/users/sessions/session-id", "DELETE"],
    ["/api/v1/users/linked-account", "DELETE"],
  ]) {
    it(`does not exempt public/cookie-only ${route} even with a real token`, async () => {
      assert.equal((await proxy(hostile(route, `Bearer ${token}`, method))).status, 403);
    });
  }

  it("allows cookie mutations from configured trusted origins", async () => {
    for (const allowed of [origin, "https://trusted.example"]) {
      assertContinues(
        await proxy(request("/api/v1/accounts", { origin: allowed, cookie: sessionCookie })),
      );
    }
  });

  it("rejects tokens before cookie-backed session/account handlers can act on another user", async () => {
    const sessions = await db.select().from(schema.session);
    const accounts = await db.select().from(schema.account);
    const { GET: listSessions } = await import("../src/app/api/v1/users/sessions/route.ts");
    const { DELETE: revoke } = await import("../src/app/api/v1/users/sessions/[id]/route.ts");
    const { GET: linked, DELETE: unlink } = await import(
      "../src/app/api/v1/users/linked-account/route.ts"
    );
    const headers = { origin, authorization: `Bearer ${token}`, cookie: sessionCookie };
    const responses = [
      await listSessions(request("/api/v1/users/sessions", headers, undefined, "GET")),
      await revoke(request("/api/v1/users/sessions/other-session", headers, undefined, "DELETE"), {
        params: Promise.resolve({ id: "other-session" }),
      }),
      await linked(request("/api/v1/users/linked-account", headers, undefined, "GET")),
      await unlink(
        request("/api/v1/users/linked-account", headers, { account_id: "other-account" }, "DELETE"),
      ),
    ];
    for (const response of responses) {
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error, "API_TOKEN_FORBIDDEN");
    }
    assert.deepEqual(await db.select().from(schema.session), sessions);
    assert.deepEqual(await db.select().from(schema.account), accounts);
    // The session-only API still accepts its own cookie identity.
    const ownSessions = await listSessions(
      request("/api/v1/users/sessions", { origin, cookie: sessionCookie }, undefined, "GET"),
    );
    assert.equal(ownSessions.status, 200);
    assert.ok((await ownSessions.json()).sessions.length > 0);
  });

  it("retains unknown-token 401 ordering on cookie-authority protected routes", async () => {
    const resolved = await resolveUser(
      hostile("/api/v1/users/sessions", `Bearer ${"cd".repeat(32)}`, "GET"),
    );
    assert.equal(resolved.user, null);
    if (!resolved.user) assert.equal(resolved.response.status, 401);
    assert.equal(
      (
        await proxy(
          hostile("/api/v1/users/sessions/other-session", `Bearer ${"cd".repeat(32)}`, "DELETE"),
        )
      ).status,
      401,
    );
  });

  it("uses Fetch Metadata when Origin is absent", async () => {
    for (const site of ["same-site", "cross-site"]) {
      assert.equal(
        (
          await proxy(
            request("/api/v1/accounts", { "sec-fetch-site": site, cookie: sessionCookie }),
          )
        ).status,
        403,
      );
      assertContinues(
        await proxy(
          request("/api/v1/accounts", { "sec-fetch-site": site, authorization: `Bearer ${token}` }),
        ),
      );
    }
    assertContinues(await proxy(request("/api/v1/accounts", { cookie: sessionCookie })));
    assertContinues(
      await proxy(
        request("/api/v1/accounts", { "sec-fetch-site": "same-origin", cookie: sessionCookie }),
      ),
    );
  });

  it("keeps safe methods and better-auth's separate HTTP surface outside this guard", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      assertContinues(
        await proxy(
          request("/api/v1/accounts", { origin: "https://evil.example" }, undefined, method),
        ),
      );
    }
    assertContinues(
      await proxy(request("/api/auth/sign-in/username", { origin: "https://evil.example" })),
    );
  });

  it("has not invalidated the cookie session while rejecting requests", async () => {
    const session = await auth.api.getSession({ headers: new Headers({ cookie: sessionCookie }) });
    assert.equal(Number(session?.user.id), adminId);
  });
});

describe("new password policy", () => {
  it("requires twelve characters for new accounts while accepting an unchanged legacy password", async () => {
    await assert.rejects(() =>
      createUserAccount({ login: "shortfixture", password: "eight888", internalCreate: true }),
    );
    const [rejected] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.username, "shortfixture"));
    assert.equal(rejected, undefined);

    const legacyUserId = await createUserAccount({
      login: "legacyfixture",
      password: "twelve-chars",
      internalCreate: true,
    });
    const oldPassword = "eight888";
    await db
      .update(schema.account)
      .set({ password: await bcrypt.hash(oldPassword, 4) })
      .where(
        and(eq(schema.account.userId, legacyUserId), eq(schema.account.providerId, "credential")),
      );

    const response = await authPost(
      request(
        "/api/auth/sign-in/username",
        { origin },
        { username: "legacyfixture", password: oldPassword },
      ),
    );
    assert.equal(response.status, 200);
  });
});

it("books an integration expense once and restores the balance when deleted", async () => {
  const { POST: create } = await import("../src/app/api/v1/integrations/transactions/route.ts");
  const { DELETE: remove } = await import("../src/app/api/v1/transactions/[id]/route.ts");
  const [account] = await db
    .insert(schema.accounts)
    .values({
      name: "Integration expense fixture",
      type: "cash",
      userId: tokenOwnerId,
      balance: "100",
    })
    .returning();
  const path = "/api/v1/integrations/transactions";
  const headers = { origin, authorization: `Bearer ${token}` };
  const response = await create(
    request(path, headers, {
      account_id: account.id,
      type: "expense",
      amount: 12.5,
      date: "2026-03-01",
    }),
  );
  assert.equal(response.status, 201);
  const { transaction } = await response.json();
  const readBalance = async () => {
    const [row] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, account.id));
    return Number(row.balance);
  };
  assert.equal(await readBalance(), 87.5);
  const removed = await remove(
    request(`/api/v1/transactions/${transaction.id}`, headers, undefined, "DELETE"),
    {
      params: Promise.resolve({ id: String(transaction.id) }),
    },
  );
  assert.equal(removed.status, 204);
  assert.equal(await readBalance(), 100);
});
