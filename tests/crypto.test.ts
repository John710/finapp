// @ts-nocheck -- ported from the JS vitest suite; typed coverage grows with new tests
import { describe, it } from "node:test";
import { decrypt, encrypt } from "../src/lib/crypto.ts";
import { expect } from "./helpers.ts";

// ENCRYPTION_KEY comes from tests/loader.mjs, which runs before this module
// (and its env import) is loaded.

describe("crypto", () => {
  it("round-trips a value", () => {
    expect(decrypt(encrypt("secret value"))).toBe("secret value");
  });

  it("refuses a truncated GCM auth tag", () => {
    const [iv, tag, data] = encrypt("secret value").split(":");
    // A 4-byte tag would be accepted by GCM unless the tag length is pinned
    expect(decrypt(`${iv}:${tag.slice(0, 8)}:${data}`)).toBeNull();
  });
});
