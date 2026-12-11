/**
 * FinApp — credential rules shared by the auth routes.
 *
 * bcrypt only reads the first 72 bytes of a password: everything after that is
 * silently ignored, so a longer password would be accepted with a different
 * suffix. Passwords are refused above this limit instead of being truncated.
 */
export const BCRYPT_MAX_BYTES = 72;

export function passwordTooLong(password: string): boolean {
  return Buffer.byteLength(String(password ?? ""), "utf8") > BCRYPT_MAX_BYTES;
}
