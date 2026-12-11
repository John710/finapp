/**
 * FinApp — parsing route `:id` segments.
 *
 * Kept dependency-free (no next/server) so tests and plain scripts can use
 * it outside the Next runtime; route handlers answer 400 on null.
 */

/** A decimal integer >= 1, or null (→ callers answer 400, never 404/500). */
export function parseIdParam(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1 ? value : null;
}
