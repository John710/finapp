/** Shared profile response contracts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { createProfileApi } from "../src/lib/profile-api.ts";
import { createProfileAuthApi } from "../src/lib/profile-auth-api.ts";
import { ProfileError } from "../src/lib/profile-contract.ts";
import { createProfileKeyApi } from "../src/lib/profile-key-api.ts";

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
