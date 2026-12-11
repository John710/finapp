/**
 * FinApp — symmetric encryption for stored secrets (coingecko keys, shoutrrr
 * URLs), AES-256-GCM. Ported from the former backend service; the ciphertext
 * format is unchanged, so existing stored values keep decrypting.
 */
import crypto from "node:crypto";
import { env } from "./env.ts";

const ALGO = "aes-256-gcm";
const AUTH_TAG_LENGTH = 16;

export function validateEncryptionKey(): void {
  const key = env.ENCRYPTION_KEY;
  if (!key) {
    throw new Error("ENCRYPTION_KEY is not set");
  }
  if (key.length !== 64 || !/^[0-9a-fA-F]+$/.test(key)) {
    throw new Error("ENCRYPTION_KEY must be 64 hex characters (32 bytes)");
  }
}

function getKey(): Buffer {
  validateEncryptionKey();
  return Buffer.from(env.ENCRYPTION_KEY as string, "hex");
}

export function encrypt(text: string | null | undefined): string | null | undefined {
  if (text === null || text === undefined) return text;
  const key = getKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decrypt(encrypted: string | null | undefined): string | null | undefined {
  if (encrypted === null || encrypted === undefined) return encrypted;
  if (typeof encrypted !== "string" || encrypted.split(":").length !== 3) {
    // Not encrypted (legacy plaintext value)
    return encrypted;
  }
  try {
    const key = getKey();
    const [ivHex, authTagHex, ciphertextHex] = encrypted.split(":") as [string, string, string];
    // Pin the tag length: without it GCM accepts a truncated tag (down to 4
    // bytes), which makes forging a ciphertext far cheaper.
    const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"), {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextHex, "hex")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    // Corrupted ciphertext or a key mismatch (e.g. ENCRYPTION_KEY rotated
    // without re-encryption): treat the value as absent instead of failing
    // the whole request.
    return null;
  }
}
