/** Delivery settings contract with an isolated storage and transport fixture. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { createDeliveryStore } from "@/lib/profile-delivery-store";

function fixture() {
  let current = {
    publicKey: "current-public",
    privateKey: "stored-private",
    subject: "mailto:fixture@example.test",
    targets: "stored-target",
  } as {
    publicKey: string | null;
    privateKey: string | null;
    subject: string | null;
    targets: string | null;
  };
  const saved = new Map<string, string>();
  const store = createDeliveryStore<string>({
    settings: async () => current,
    subscribed: async (id, endpoint) => saved.get(endpoint) === id,
    rotate: async (_id, keys) => {
      current = { ...current, ...keys };
      saved.clear();
    },
    putSubscription: async (id, sub) => {
      saved.set(sub.endpoint, id);
    },
    dropSubscription: async (id, endpoint) => {
      if (saved.get(endpoint) === id) saved.delete(endpoint);
    },
    setTargets: async (_id, targets) => {
      current = { ...current, targets };
    },
    encrypt: (value) => "fixture:" + value,
    checkEndpoint: async () => {},
    locked: (_id, operation) => operation(),
    testBell: async () => {},
    testPush: async () => ({ sent: 1, failed: 0 }),
    testTargets: async () => {},
  });
  return { store, current: () => current };
}

it("reports only public delivery details and verifies subscription ownership", async () => {
  const { store } = fixture();
  const endpoint = "https://push.example.test/device";
  await store.subscribe("one", "current-public", {
    endpoint,
    keys: { p256dh: "key", auth: "auth" },
  });
  assert.deepEqual(await store.state("one", endpoint), {
    publicKey: "current-public",
    subjectEmail: "fixture@example.test",
    shoutrrrConfigured: true,
    subscribed: true,
  });
  assert.equal((await store.state("two", endpoint)).subscribed, false);
  await store.unsubscribe("two", endpoint);
  assert.equal((await store.state("one", endpoint)).subscribed, true);
});

it("encrypts new keys and rejects a browser attempting to save an old subscription", async () => {
  const { store, current } = fixture();
  await store.setVapid("one", {
    publicKey: "next-public",
    privateKey: "next-private",
    subject: "mailto:x@example.test",
  });
  assert.equal(current().privateKey, "fixture:next-private");
  await assert.rejects(
    () =>
      store.subscribe("one", "current-public", {
        endpoint: "https://push.example.test/device",
        keys: { p256dh: "key", auth: "auth" },
      }),
    { status: 409 },
  );
  await store.saveShoutrrr(
    "one",
    "telegram://fixture@telegram?chats=a,b, https://hooks.example.test/x",
  );
  assert.equal(
    current().targets,
    "fixture:telegram://fixture@telegram?chats=a,b\nhttps://hooks.example.test/x",
  );
  await store.saveShoutrrr("one", null);
  await assert.rejects(() => store.testShoutrrr("one"), { status: 503 });
});
