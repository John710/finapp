/** Driver constraint codes, including Drizzle causes. Cyclic causes terminate safely. */
function chain(error: unknown): unknown[] {
  const values: unknown[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current !== null && current !== undefined && !seen.has(current)) {
    seen.add(current);
    values.push(current);
    current = typeof current === "object" ? (current as { cause?: unknown }).cause : undefined;
  }
  return values;
}
function hasAny(error: unknown, codes: readonly string[], errnos: readonly number[]): boolean {
  return chain(error).some((item) => {
    if (!item || typeof item !== "object") return false;
    const value = item as { code?: unknown; errno?: unknown };
    return (
      (typeof value.code === "string" && codes.includes(value.code)) ||
      (typeof value.errno === "number" && errnos.includes(value.errno))
    );
  });
}
export function errorText(error: unknown): string {
  return chain(error)
    .map((item) => {
      const message = (item as { message?: unknown }).message;
      return typeof message === "string" ? message : String(item);
    })
    .join("\n");
}
export function isUniqueViolation(error: unknown): boolean {
  return hasAny(
    error,
    ["23505", "ER_DUP_ENTRY", "SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY"],
    [1062],
  );
}
export function isForeignKeyViolation(error: unknown): boolean {
  return hasAny(
    error,
    ["23503", "ER_ROW_IS_REFERENCED_2", "ER_NO_REFERENCED_ROW_2", "SQLITE_CONSTRAINT_FOREIGNKEY"],
    [1451, 1452],
  );
}
export function isCheckViolation(error: unknown): boolean {
  return (
    hasAny(error, ["23514", "ER_CHECK_CONSTRAINT_VIOLATED", "SQLITE_CONSTRAINT_CHECK"], [3819]) ||
    /check constraint failed|violates check constraint/i.test(errorText(error))
  );
}
