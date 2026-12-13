import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeSecretKey,
  decryptLegacyFinapp,
  decryptLegacyHomehub,
  decryptVersionedSecret,
  encryptVersionedSecret,
  isVersionedSecret,
  SECRET_PREFIX,
} from "../src/lib/secret-crypto.mjs";
import { LEGACY_FINAPP, LEGACY_HOMEHUB, LEGACY_PLAINTEXT } from "./secret-crypto-vectors.mjs";

const key = Buffer.alloc(32, 7);

describe("shared authenticated secret format", () => {
  for (const plaintext of ["", "secret", "токен-🔑", "suite-secret:v1:literal", "a\0b"]) {
    it(`round-trips ${JSON.stringify(plaintext)} with randomized IVs`, () => {
      const first = encryptVersionedSecret(plaintext, key);
      const second = encryptVersionedSecret(plaintext, key);
      assert.ok(first.startsWith(SECRET_PREFIX));
      assert.notEqual(first, second);
      assert.equal(decryptVersionedSecret(first, key), plaintext);
      assert.equal(decryptVersionedSecret(second, key), plaintext);
    });
  }
  it("rejects mutations of IV, ciphertext and the complete authentication tag", () => {
    const secret = encryptVersionedSecret("payload", key);
    const payload = Buffer.from(secret.slice(SECRET_PREFIX.length), "base64url");
    for (const index of [0, 12, payload.length - 1]) {
      const corrupted = Buffer.from(payload);
      corrupted[index] ^= 1;
      assert.throws(() =>
        decryptVersionedSecret(SECRET_PREFIX + corrupted.toString("base64url"), key),
      );
    }
    assert.throws(() => decryptVersionedSecret(secret, Buffer.alloc(32, 8)));
    assert.throws(() =>
      decryptVersionedSecret(SECRET_PREFIX + payload.subarray(0, -12).toString("base64url"), key),
    );
    // Removing the authenticated prefix must not make it readable as a legacy blob.
    assert.throws(() => decryptLegacyHomehub(payload.toString("base64"), key));
  });
  it("rejects unsupported versions and non-canonical or incomplete payloads", () => {
    const valid = encryptVersionedSecret("", key);
    for (const malformed of [
      valid.replace(":v1:", ":v2:"),
      `${valid}=`,
      `${valid}\n`,
      SECRET_PREFIX,
      `${SECRET_PREFIX}AA`,
      `${SECRET_PREFIX}!${valid.slice(SECRET_PREFIX.length)}`,
    ]) {
      assert.ok(isVersionedSecret(malformed));
      assert.throws(() => decryptVersionedSecret(malformed, key));
    }
    assert.throws(() => decryptVersionedSecret(valid.replace("suite-secret:", "secret:"), key));
  });
  it("reads deterministic legacy fixtures with both historic IV lengths", () => {
    assert.equal(decryptLegacyHomehub(LEGACY_HOMEHUB, key), LEGACY_PLAINTEXT);
    assert.equal(decryptLegacyFinapp(LEGACY_FINAPP, key), LEGACY_PLAINTEXT);
    assert.equal(decryptLegacyHomehub(` \n${LEGACY_HOMEHUB}\n`, key), LEGACY_PLAINTEXT);
    assert.throws(() => decryptLegacyHomehub(LEGACY_HOMEHUB, Buffer.alloc(32, 8)));
    const [iv, tag, body] = LEGACY_FINAPP.split(":");
    assert.throws(() => decryptLegacyFinapp(`${iv}:${tag.slice(0, 8)}:${body}`, key));
  });
  it("preserves historic key encodings without trimming environment values", () => {
    assert.deepEqual(decodeSecretKey(key.toString("base64"), "base64", "KEY"), key);
    assert.deepEqual(decodeSecretKey(` \n${key.toString("base64")}\n`, "base64", "KEY"), key);
    assert.deepEqual(decodeSecretKey(key.toString("hex").toUpperCase(), "hex", "KEY"), key);
    for (const invalid of [
      undefined,
      "",
      "bad",
      "ab".repeat(16),
      "ab".repeat(33),
      " ab".repeat(32),
    ]) {
      assert.throws(() => decodeSecretKey(invalid, "hex", "KEY"));
    }
    assert.throws(() => decodeSecretKey(`${"ab".repeat(32)} `, "hex", "KEY"));
    assert.throws(() => decodeSecretKey(Buffer.alloc(31).toString("base64"), "base64", "KEY"));
  });
});
