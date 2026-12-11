/**
 * FinApp — ALLOWED_HOSTS exemptions. env.ts parses the environment once at
 * import, so this file sets ALLOWED_HOSTS before ssrf.ts is loaded and
 * imports it dynamically; each test file runs in its own process.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type { assertAddressAllowed } from "../src/lib/server/ssrf.ts";

process.env.ALLOWED_HOSTS = "192.168.1.50,10.0.0.0/8,127.0.0.1,gotify.lan";

let assertAllowed: typeof assertAddressAllowed;

before(async () => {
  const mod = await import("../src/lib/server/ssrf.ts");
  assertAllowed = mod.assertAddressAllowed;
});

describe("assertAddressAllowed with ALLOWED_HOSTS set", () => {
  it("allows listed IPs, CIDRs and hostnames on private addresses", () => {
    assertAllowed("192.168.1.50", "gotify.lan");
    assertAllowed("10.9.9.9", "anything.example");
    assertAllowed("192.168.1.99", "gotify.lan"); // hostname entry exempts its resolutions
  });

  it("still blocks loopback even when listed", () => {
    assert.throws(() => assertAllowed("127.0.0.1", "loopback.example"), /blocked/);
    assert.throws(() => assertAllowed("127.0.0.1", "127.0.0.1"), /blocked/);
  });

  it("still blocks unlisted private addresses", () => {
    assert.throws(() => assertAllowed("172.20.0.5", "other.example"), /private/);
  });
});
