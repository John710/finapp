/** Shared suite counter contracts: fixed expiry, bounded memory and fail-closed saturation. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FixedWindowCounter } from "@/lib/rate-limit-store";

describe("fixed-window counter", () => {
  it("counts reservations atomically before asynchronous work", async () => {
    const store = new FixedWindowCounter();
    const counts = await Promise.all(
      Array.from({ length: 20 }, async () => store.reserve("user", 100)),
    );
    assert.deepEqual(
      counts,
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });

  it("never extends the first reservation's deadline", () => {
    let now = 100;
    const store = new FixedWindowCounter({ clock: () => now });
    assert.equal(store.reserve("user", 10), 1);
    now = 109;
    assert.equal(store.reserve("user", 10), 2);
    now = 110;
    assert.equal(store.reserve("user", 10), 1);
  });

  it("rejects new keys at capacity without resetting existing counters", () => {
    const store = new FixedWindowCounter({ maxEntries: 2 });
    assert.equal(store.reserve("a", 100_000), 1);
    assert.equal(store.reserve("b", 100_000), 1);
    for (let i = 0; i < 100; i++) assert.equal(store.reserve(String(i), 100_000), Infinity);
    assert.equal(store.size, 2);
    assert.equal(store.reserve("a", 100_000), 2);
  });

  it("reclaims expired identities after a bounded cleanup interval", () => {
    let now = 0;
    const store = new FixedWindowCounter({ maxEntries: 1, sweepIntervalMs: 10, clock: () => now });
    store.reserve("a", 5);
    now = 6;
    assert.equal(store.reserve("b", 5), Infinity);
    now = 10;
    assert.equal(store.reserve("b", 5), 1);
    assert.equal(store.size, 1);
  });

  it("can renew its own expired key between cleanup passes", () => {
    let now = 0;
    const store = new FixedWindowCounter({ maxEntries: 1, clock: () => now });
    store.reserve("a", 5);
    now = 5;
    assert.equal(store.reserve("a", 5), 1);
  });

  it("clears exactly the successful identity", () => {
    const store = new FixedWindowCounter({ maxEntries: 2 });
    store.reserve("a", 100);
    store.reserve("b", 100);
    store.clear("a");
    assert.equal(store.reserve("b", 100), 2);
    assert.equal(store.reserve("c", 100), 1);
  });

  it("rejects invalid limits instead of creating immortal or unbounded counters", () => {
    for (const value of [0, -1, 0.5, Infinity, NaN]) {
      assert.throws(() => new FixedWindowCounter({ maxEntries: value }), RangeError);
      assert.throws(() => new FixedWindowCounter({ sweepIntervalMs: value }), RangeError);
      assert.throws(() => new FixedWindowCounter().reserve("a", value), RangeError);
    }
  });
});
