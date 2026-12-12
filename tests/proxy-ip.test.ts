/** Shared suite proxy contracts; an arbitrary leftmost header never identifies a client. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientIp, proxyIpOptions } from "@/lib/proxy-ip";

const headers = (value: string) => new Headers({ "x-forwarded-for": value });
describe("explicit proxy trust", () => {
  it("ignores all forwarded headers without configuration", () => {
    assert.equal(clientIp(headers("198.51.100.1"), ""), "unknown");
    assert.deepEqual(proxyIpOptions("").ipAddressHeaders, []);
  });
  it("uses the nearest untrusted address instead of a forged leftmost value", () => {
    assert.equal(
      clientIp(headers("203.0.113.99, 198.51.100.7, 192.0.2.10"), "192.0.2.10"),
      "198.51.100.7",
    );
  });
  it("walks multiple trusted hops and CIDRs from right to left", () => {
    assert.equal(
      clientIp(headers("198.51.100.7, 192.0.2.12, 192.0.2.10"), "192.0.2.0/24"),
      "198.51.100.7",
    );
  });
  it("accepts a single proxy-overwritten address when explicitly configured", () => {
    assert.equal(clientIp(headers("198.51.100.7"), "192.0.2.10"), "198.51.100.7");
  });
  it("does not fall back to an arbitrary X-Real-IP", () => {
    assert.equal(clientIp(new Headers({ "x-real-ip": "198.51.100.7" }), "192.0.2.10"), "unknown");
  });
  it("refuses malformed chains", () => {
    for (const value of ["garbage", "198.51.100.7, bad", ",198.51.100.7", "198.51.100.7,"])
      assert.equal(clientIp(headers(value), "192.0.2.10"), "unknown");
  });
  it("normalizes IPv6 subnets using the same library as authentication", () => {
    assert.equal(
      clientIp(headers("2001:db8:abcd:1::1234, 2001:db8:ffff::1"), "2001:db8:ffff::/48"),
      "2001:0db8:abcd:0001:0000:0000:0000:0000",
    );
  });
  it("rejects invalid configuration rather than silently trusting the wrong headers", () => {
    for (const value of [
      "bad",
      "192.0.2.1/33",
      "::1/129",
      "192.0.2.1/-1",
      "192.0.2.1/24/0",
      "192.0.2.1/",
    ])
      assert.throws(() => proxyIpOptions(value), /TRUSTED_PROXIES/);
  });
});
