/** Shared profile response contracts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { APIError } from "better-auth/api";
import type { createProfileApi } from "@/lib/profile-api";
import { createProfileAuthApi } from "@/lib/profile-auth-api";
import { ProfileError } from "@/lib/profile-contract";
import { createProfileKeyApi } from "@/lib/profile-key-api";

function profile(): ReturnType<typeof createProfileApi> {
  const handlers = {
    current: async () => ({ id: 21 }),
    async handle(_request: Request, operation: () => Promise<Response>) {
      try {
        return await operation();
      } catch (error) {
        if (error instanceof ProfileError) return new Response(null, { status: error.status });
        throw error;
      }
    },
  };
  return handlers as unknown as ReturnType<typeof createProfileApi>;
}

test("key creation and listing explicitly project response fields", async () => {
  const stored = {
    id: 8,
    name: "Fixture",
    last4: "cafe",
    createdAt: "2026-03-01 10:00:00",
    lastUsedAt: null,
    tokenHash: "internal-row-field",
    userId: 21,
  };
  const handlers = createProfileKeyApi({
    profile: profile(),
    token: { encoding: "hex" },
    list: async () => [stored],
    create: async () => stored,
    remove: async () => true,
  });
  const url = "https://profile.example/api/profile/api-keys";
  const created = await handlers.POST(
    new Request(url, {
      method: "POST",
      body: JSON.stringify({ name: "Fixture" }),
    }),
  );
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.match(createdBody.onceSecret, /^[a-f0-9]{64}$/);
  const expected = {
    id: 8,
    name: "Fixture",
    last4: "cafe",
    createdAt: "2026-03-01T10:00:00.000Z",
    lastUsedAt: null,
  };
  assert.deepEqual(createdBody.key, expected);
  assert.deepEqual(await (await handlers.GET(new Request(url))).json(), {
    keys: [expected],
    ok: true,
  });
});

test("a credential row with no password does not authorize OIDC unlinking", async () => {
  let unlinked = false;
  const handlers = createProfileAuthApi({
    profile: profile(),
    providerName: "OIDC",
    hasPassword: async () => false,
    twoFactorEnabled: async () => false,
    api: {
      getSession: async () => ({ session: { id: 1 } }),
      listSessions: async () => [],
      listUserAccounts: async () => [
        { id: 1, providerId: "credential" },
        { id: 2, providerId: "oidc" },
      ],
      revokeSession: async () => {},
      revokeOtherSessions: async () => {},
      unlinkAccount: async () => {
        unlinked = true;
      },
    },
  });
  const url = "https://profile.example/api/profile/credentials";
  const fields = await (await handlers.GET_CREDENTIALS(new Request(url))).json();
  assert.equal(fields.hasPassword, false);
  assert.equal(fields.oidcLinked, true);
  const rejected = await handlers.DELETE_CREDENTIALS(
    new Request(url, {
      method: "DELETE",
      body: JSON.stringify({ accountId: "2" }),
    }),
  );
  assert.equal(rejected.status, 403);
  assert.equal(unlinked, false);
});

test("an older sign-in only hides the session list and does not authorize revocation", async () => {
  let failure: APIError | undefined = APIError.from("FORBIDDEN", {
    code: "SESSION_NOT_FRESH",
    message: "Session is not fresh",
  });
  let revoked = false;
  const handlers = createProfileAuthApi({
    profile: profile(),
    providerName: null,
    hasPassword: async () => true,
    twoFactorEnabled: async () => false,
    api: {
      getSession: async () => ({ session: { id: 1 } }),
      listSessions: async () => {
        if (failure) throw failure;
        return [];
      },
      listUserAccounts: async () => [],
      revokeSession: async () => {
        revoked = true;
      },
      revokeOtherSessions: async () => {},
      unlinkAccount: async () => {},
    },
  });
  const url = "https://profile.example/api/profile/session-list";
  const get = () => handlers.GET_SESSIONS(new Request(url));
  const stale = await get();
  assert.equal(stale.status, 200);
  assert.deepEqual(await stale.json(), { sessions: [], reauthenticationRequired: true });
  await assert.rejects(handlers.DELETE_SESSION(new Request(url, { method: "DELETE" }), "1"), {
    statusCode: 403,
  });
  assert.equal(revoked, false);

  failure = APIError.from("FORBIDDEN", { code: "FORBIDDEN", message: "Forbidden" });
  await assert.rejects(get(), { statusCode: 403 });
  failure = undefined;
  assert.deepEqual(await (await get()).json(), { sessions: [] });
});
