/**
 * FinApp — the SSRF guard (server/ssrf.ts, ported from HomeHub): the address
 * classes, the always-blocked floor, the private-network gate and the
 * shoutrrr-shaped target check.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseIdParam } from "../src/lib/id-param.ts";
import {
  assertAddressAllowed,
  assertShoutrrrTargetAllowed,
  assertUrlAllowed,
} from "../src/lib/server/ssrf.ts";

describe("parseIdParam", () => {
  it("accepts decimal ids", () => {
    assert.equal(parseIdParam("1"), 1);
    assert.equal(parseIdParam("42"), 42);
  });

  it("rejects malformed ids", () => {
    for (const raw of ["", "abc", "-1", "0", "1.5", " 1", "1 ", "9999999999999999999"]) {
      assert.equal(parseIdParam(raw), null, raw);
    }
  });
});

describe("assertAddressAllowed (default posture: private blocked)", () => {
  it("always blocks loopback and link-local", () => {
    for (const ip of ["127.0.0.1", "::1", "169.254.169.254", "fe80::1"]) {
      assert.throws(() => assertAddressAllowed(ip, "x.example"), /blocked/, ip);
    }
  });

  it("blocks private and CGNAT addresses", () => {
    for (const ip of [
      "10.0.0.5",
      "172.16.0.9",
      "192.168.1.50",
      "100.64.1.1",
      "fc00::1",
      "198.18.0.7",
    ]) {
      assert.throws(() => assertAddressAllowed(ip, "x.example"), /private/, ip);
    }
  });

  it("sees through IPv4-embedded IPv6 forms", () => {
    assert.throws(() => assertAddressAllowed("::ffff:127.0.0.1", "x.example"), /blocked/);
    assert.throws(() => assertAddressAllowed("::ffff:192.168.1.1", "x.example"), /private/);
    assert.throws(() => assertAddressAllowed("64:ff9b::a00:1", "x.example"), /private/);
    assert.throws(() => assertAddressAllowed("2002:7f00:1::1", "x.example"), /blocked/);
  });

  it("lets public addresses through", () => {
    assertAddressAllowed("93.184.216.34", "example.com");
    assertAddressAllowed("2606:2800:220:1:248:1893:25c8:1946", "example.com");
  });
});

describe("assertUrlAllowed / assertShoutrrrTargetAllowed", () => {
  it("blocks a loopback http target", async () => {
    await assert.rejects(assertUrlAllowed("http://127.0.0.1:9/hook"), /blocked/);
  });

  it("blocks a LAN gotify target by default", async () => {
    await assert.rejects(
      assertShoutrrrTargetAllowed("gotify://192.168.1.50:8080/token"),
      /private/,
    );
  });

  it("lets a token-shaped shoutrrr host through (telegram bot id)", async () => {
    await assertShoutrrrTargetAllowed("telegram://123456:ABC-DEF1234ghIkl-connect");
  });

  it("lets an unresolvable token host through for non-http schemes", async () => {
    await assertShoutrrrTargetAllowed("custom://no-such-host.invalid/path");
  });

  it("fails closed for an unresolvable http host", async () => {
    await assert.rejects(assertUrlAllowed("http://no-such-host.invalid/hook"));
  });
});
