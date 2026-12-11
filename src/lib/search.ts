/**
 * FinApp — the matching rules of the search (Ctrl+K): pure helpers shared by
 * the /api/v1/search route (which filters) and unit tests. A query matches when every character of
 * it appears in order (a subsequence) — the loose end of "starts with" and "contains" — and
 * ranks exact > prefix > substring > subsequence.
 * (The suite pattern from HomeHub's lib/search.ts.)
 */

/** The query as the matcher sees it: trimmed and lowercased (Cyrillic-safe). */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/** Whether every character of the query appears in the text, in order. */
function isSubsequence(text: string, query: string): boolean {
  let qi = 0;
  for (const ch of text) {
    if (ch === query[qi]) qi++;
    if (qi >= query.length) return true;
  }
  return query.length === 0;
}

/**
 * How well a text matches the query: 0 exact, 1 prefix, 2 substring, 3 subsequence —
 * or null when it does not match at all. Lower is better.
 */
export function scoreMatch(text: string, query: string): number | null {
  const needle = normalizeQuery(query);
  if (needle === "") return null;
  const haystack = text.toLowerCase();
  if (haystack === needle) return 0;
  if (haystack.startsWith(needle)) return 1;
  if (haystack.includes(needle)) return 2;
  return isSubsequence(haystack, needle) ? 3 : null;
}

/** Whether a text matches the query at all (any rank). */
export function matchesQuery(text: string, query: string): boolean {
  return scoreMatch(text, query) !== null;
}

/** The best (lowest) rank across several candidate texts, or null when none match. */
export function bestScore(texts: readonly string[], query: string): number | null {
  let best: number | null = null;
  for (const text of texts) {
    const score = scoreMatch(text, query);
    if (score !== null && (best === null || score < best)) best = score;
    if (best === 0) break;
  }
  return best;
}
