/** FinApp adapters: bounded counters, trusted identity and real credential routes. */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { before, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { migrateTestDb } from "./helpers.ts";

const origin = "https://finapp.example";
// Exercise production's shared-IP fallback, rather than development localhost inference.
Object.assign(process.env, { NODE_ENV: "production" });
process.env.DATABASE_URL = `file:${path.join(mkdtempSync(path.join(os.tmpdir(), "finapp-limits-")), "test.db")}`;
process.env.BETTER_AUTH_SECRET = "limit-test-secret-0123456789abcdef";
process.env.ENCRYPTION_KEY = "ab".repeat(32);
process.env.BETTER_AUTH_URL = origin;
process.env.TRUSTED_ORIGINS = "";
process.env.TRUSTED_PROXIES = "";
process.env.OIDC_ISSUER = "";
process.env.OIDC_CLIENT_ID = "";
process.env.OIDC_CLIENT_SECRET = "";

let now = 0;
let limiter: typeof import("../src/lib/rate-limit.ts");
let env: typeof import("../src/lib/env.ts").env;

before(async () => {
  // The shared store captures its clock at construction. Inject only the
  // adapter's clock, then restore wall time before auth/database operations.
  const realNow = Date.now;
  Date.now = () => now;
  try {
    limiter = await import("../src/lib/rate-limit.ts");
  } finally {
    Date.now = realNow;
  }
  ({ env } = await import("../src/lib/env.ts"));
});

describe("FinApp rate-limit adapter", () => {
  it("preserves the default ten attempts and custom fixed-window limits", () => {
    for (let count = 0; count < 10; count++) assert.equal(limiter.rateLimited("defaults"), false);
    assert.equal(limiter.rateLimited("defaults"), true);
    assert.equal(limiter.rateLimited("custom", 2, 1_000), false);
    assert.equal(limiter.rateLimited("custom", 2, 1_000), false);
    assert.equal(limiter.rateLimited("custom", 2, 1_000), true);
    now = 999;
    assert.equal(limiter.rateLimited("custom", 2, 1_000), true);
    now = 1_000;
    assert.equal(limiter.rateLimited("custom", 2, 1_000), false);
  });

  it("reserves parallel attempts before asynchronous work", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, async () => limiter.rateLimited("parallel", 5)),
    );
    assert.deepEqual(
      results,
      Array.from({ length: 20 }, (_, index) => index >= 5),
    );
  });

  it("fails closed at capacity without resetting existing keys, then reclaims expiry", () => {
    now = 1_000_000;
    for (let index = 0; index < 10_000; index++)
      assert.equal(limiter.rateLimited(`filled-${index}`, 2), false);
    for (let index = 0; index < 100; index++)
      assert.equal(limiter.rateLimited(`overflow-${index}`), true);
    assert.equal(limiter.rateLimited("filled-0", 2), false);
    assert.equal(limiter.rateLimited("filled-0", 2), true);
    now += 60_000;
    assert.equal(limiter.rateLimited("after-expiry", 1), false);
    assert.equal(limiter.rateLimited("after-expiry", 1), true);
  });

  it("ignores spoofed forwarded identities by default", () => {
    assert.equal(env.TRUSTED_PROXIES, "");
    assert.equal(
      limiter.clientIp(
        new Headers({ "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2" }),
      ),
      "unknown",
    );
  });

  it("uses configured proxy-chain traversal through the env adapter", () => {
    env.TRUSTED_PROXIES = "192.0.2.10";
    try {
      assert.equal(
        limiter.clientIp(
          new Headers({ "x-forwarded-for": "203.0.113.99, 198.51.100.7, 192.0.2.10" }),
        ),
        "198.51.100.7",
      );
    } finally {
      env.TRUSTED_PROXIES = "";
    }
  });

  it("real successful logins count toward the fixed limit and spoofed headers cannot reset it", async () => {
    now = 2_000_000;
    await migrateTestDb();
    const { auth, createUserAccount } = await import("../src/lib/auth-server.ts");
    const context = await auth.$context;
    assert.deepEqual(context.options.advanced?.ipAddress, {
      trustedProxies: [],
      ipAddressHeaders: [],
    });
    assert.equal(context.options.advanced?.database?.generateId, "serial");
    const userId = await createUserAccount({
      login: "limitowner",
      password: "fixture-password-123",
      internalCreate: true,
    });
    assert.ok(Number.isInteger(userId) && userId > 0);
    const { POST: login } = await import("../src/app/api/v1/auth/login/route.ts");
    let sequence = 0;
    const attempt = (password: string) =>
      login(
        new NextRequest(`${origin}/api/v1/auth/login`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `198.51.100.${++sequence}`,
            "x-real-ip": `203.0.113.${sequence}`,
          },
          body: JSON.stringify({ login: "limitowner", password }),
        }),
      );
    assert.equal((await attempt("fixture-password-123")).status, 200);
    assert.equal((await attempt("fixture-password-123")).status, 200);
    for (let index = 0; index < 8; index++)
      assert.equal((await attempt("wrong-password")).status, 401);
    assert.equal((await attempt("fixture-password-123")).status, 429);
    now += 60_000;
    assert.equal((await attempt("fixture-password-123")).status, 200);
  });

  it("better-auth's raw HTTP gate also ignores rotated forwarded IPs by default", async () => {
    const { POST: authPost } = await import("../src/app/api/auth/[...all]/route.ts");
    const statuses: number[] = [];
    for (let index = 0; index < 4; index++) {
      const username = `forgedlimit${index}`;
      const response = await authPost(
        new NextRequest(`${origin}/api/auth/sign-up/email`, {
          method: "POST",
          headers: {
            origin,
            host: "finapp.example",
            "content-type": "application/json",
            "x-forwarded-for": `198.51.100.${index + 1}`,
          },
          body: JSON.stringify({
            username,
            name: username,
            email: `${username}@example.com`,
            password: "fixture-password-123",
          }),
        }),
      );
      statuses.push(response.status);
    }
    assert.deepEqual(statuses, [403, 403, 403, 429]);
  });
});
