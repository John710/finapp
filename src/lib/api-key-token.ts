/** Shared entropy/digest primitive. Token formats remain part of each application's protocol. */
import { createHash, randomBytes } from "node:crypto";
export function hashApiKeyToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
export function createApiKeyToken(
  options: { prefix?: string; encoding?: "hex" | "base64url" } = {},
) {
  const token = (options.prefix ?? "") + randomBytes(32).toString(options.encoding ?? "base64url");
  return { token, tokenHash: hashApiKeyToken(token), last4: token.slice(-4) };
}
/** Presence is retained so a malformed/unknown key can never fall back to a cookie identity. */
export function bearerCredential(
  header: string | null,
  format: RegExp,
): { present: boolean; token: string | null } {
  if (header === null) return { present: false, token: null };
  const match = /^Bearer ([^\s]+)$/i.exec(header),
    token = match?.[1];
  return { present: true, token: token && format.test(token) ? token : null };
}
