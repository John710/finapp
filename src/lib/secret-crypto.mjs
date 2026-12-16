import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Shared suite format. Keep this file identical in HomeHub and FinApp. */
export const SECRET_PREFIX = "suite-secret:v1:";
const NAMESPACE = "suite-secret:";
const ALGORITHM = "aes-256-gcm";
const TAG_LENGTH = 16;
const IV_LENGTH = 12;

/** Decode existing key encodings without trimming or changing their legacy rules.
 * @param {string | undefined} raw
 * @param {"base64" | "hex"} encoding
 * @param {string} variable
 */
export function decodeSecretKey(raw, encoding, variable) {
  if (!raw) throw new Error(`[crypto] ${variable} is not set`);
  if (encoding === "hex" && (raw.length !== 64 || !/^[0-9a-fA-F]+$/.test(raw))) {
    throw new Error(`[crypto] ${variable} must be 64 hex characters (32 bytes)`);
  }
  const key = Buffer.from(raw, encoding);
  if (key.length !== 32) {
    throw new Error(`[crypto] ${variable} must be a 32-byte ${encoding} key`);
  }
  return key;
}

/** @param {string} plaintext @param {Buffer} key */
export function encryptVersionedSecret(plaintext, key) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  cipher.setAAD(Buffer.from(SECRET_PREFIX));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return SECRET_PREFIX + Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64url");
}

/** @param {string} value */
export function isVersionedSecret(value) {
  return value.startsWith(NAMESPACE);
}

/** @param {string} value @param {Buffer} key */
export function decryptVersionedSecret(value, key) {
  if (!value.startsWith(SECRET_PREFIX)) throw new Error("[crypto] Unsupported secret version");
  const payload = value.slice(SECRET_PREFIX.length);
  const bytes = Buffer.from(payload, "base64url");
  if (
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    bytes.toString("base64url") !== payload ||
    bytes.length < IV_LENGTH + TAG_LENGTH
  ) {
    throw new Error("[crypto] Invalid secret envelope");
  }
  return decryptGcm(
    bytes.subarray(0, IV_LENGTH),
    bytes.subarray(-TAG_LENGTH),
    bytes.subarray(IV_LENGTH, -TAG_LENGTH),
    key,
    SECRET_PREFIX,
  );
}

/** Legacy HomeHub: permissive base64 decoding remains compatible with existing blobs.
 * @param {string} value @param {Buffer} key
 */
export function decryptLegacyHomehub(value, key) {
  const bytes = Buffer.from(value, "base64");
  if (bytes.length < IV_LENGTH + TAG_LENGTH) throw new Error("[crypto] Invalid secret blob");
  return decryptGcm(
    bytes.subarray(0, IV_LENGTH),
    bytes.subarray(-TAG_LENGTH),
    bytes.subarray(IV_LENGTH, -TAG_LENGTH),
    key,
  );
}

/** Legacy FinApp: retain Node's existing hex/IV decoding; pin the full GCM tag.
 * @param {string} value @param {Buffer} key
 */
export function decryptLegacyFinapp(value, key) {
  const [iv, tag, ciphertext] = value.split(":");
  return decryptGcm(
    Buffer.from(iv, "hex"),
    Buffer.from(tag, "hex"),
    Buffer.from(ciphertext, "hex"),
    key,
  );
}

/** @param {Buffer} iv @param {Buffer} tag @param {Buffer} ciphertext @param {Buffer} key @param {string} [aad] */
function decryptGcm(iv, tag, ciphertext, key, aad) {
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });
  if (aad !== undefined) decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
