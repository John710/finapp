import { env } from "./env.ts";
import {
  decodeSecretKey,
  decryptLegacyFinapp,
  decryptVersionedSecret,
  encryptVersionedSecret,
  isVersionedSecret,
} from "./secret-crypto.mjs";

function getKey(): Buffer {
  return decodeSecretKey(env.ENCRYPTION_KEY, "hex", "ENCRYPTION_KEY");
}

export function validateEncryptionKey(): void {
  getKey();
}

export function encrypt(text: string | null | undefined): string | null | undefined {
  if (text === null || text === undefined) return text;
  return encryptVersionedSecret(String(text), getKey());
}

export function decrypt(encrypted: string | null | undefined): string | null | undefined {
  if (encrypted === null || encrypted === undefined) return encrypted;
  if (typeof encrypted !== "string") return encrypted;
  // Preserve legacy plaintext handling; reserved versioned envelopes never fall back.
  if (!isVersionedSecret(encrypted) && encrypted.split(":").length !== 3) return encrypted;
  try {
    return isVersionedSecret(encrypted)
      ? decryptVersionedSecret(encrypted, getKey())
      : decryptLegacyFinapp(encrypted, getKey());
  } catch {
    // Keep the existing caller contract: unusable stored credentials are absent.
    return null;
  }
}
