/**
 * Shared suite write-result normalization. Conditional state transitions use
 * affected-row counts instead of re-reading predicates that the write changed.
 * Unknown result formats fail closed rather than reporting a successful claim.
 */
export function affectedRows(result: unknown): number {
  if (!result || typeof result !== "object") return 0;
  const value = result as Record<string, unknown>;
  for (const key of ["affectedRows", "changes", "rowCount", "count"]) {
    const count = value[key];
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) return count;
  }
  // mysql2 returns [ResultSetHeader, fields]; mysql-proxy returns [ResultSetHeader].
  if (Array.isArray(result) && result[0] && typeof result[0] === "object") {
    const count = (result[0] as Record<string, unknown>).affectedRows;
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) return count;
  }
  return 0;
}
