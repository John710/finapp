import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decrypt, encrypt } from "../src/lib/crypto.ts";
// The deterministic legacy fixture uses the suite's dummy key, not the loader's default.
import { env } from "../src/lib/env.ts";
import { LEGACY_FINAPP, LEGACY_PLAINTEXT } from "./secret-crypto-vectors.mjs";

describe("FinApp crypto adapter", () => {
  it("writes versioned secrets while preserving null, undefined and legacy plaintext", () => {
    assert.equal(decrypt(encrypt("secret value")), "secret value");
    assert.match(encrypt("secret value") as string, /^suite-secret:v1:/);
    for (const value of [null, undefined]) {
      assert.equal(encrypt(value), value);
      assert.equal(decrypt(value), value);
    }
    assert.equal(decrypt("legacy api key"), "legacy api key");
    assert.equal(decrypt(""), "");
  });
  it("reads historic hex blobs and returns null for unusable ciphertext", () => {
    const original = env.ENCRYPTION_KEY;
    try {
      env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("hex");
      assert.equal(decrypt(LEGACY_FINAPP), LEGACY_PLAINTEXT);
      const [iv, tag, data] = LEGACY_FINAPP.split(":");
      assert.equal(decrypt(`${iv}:${tag.slice(0, 8)}:${data}`), null);
      assert.equal(decrypt("suite-secret:v2:invalid"), null);
      assert.equal(decrypt("suite-secret:v1:invalid"), null);
      assert.equal(decrypt("a:b:c"), null);
      env.ENCRYPTION_KEY = "ab".repeat(32);
      assert.equal(decrypt(LEGACY_FINAPP), null);
      env.ENCRYPTION_KEY = "";
      assert.equal(decrypt(LEGACY_FINAPP), null);
      assert.equal(decrypt("plain"), "plain");
      assert.throws(() => encrypt("secret"), /ENCRYPTION_KEY/);
    } finally {
      env.ENCRYPTION_KEY = original;
    }
  });
});
