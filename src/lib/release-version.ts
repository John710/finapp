/** Shared release-number semantics: beta builds compare with their numeric release core. */
export function parseVersion(text: string | null | undefined): number[] | null {
  if (typeof text !== "string") return null;
  const core = text.trim().replace(/^v/i, "").split("-")[0] ?? "";
  if (!/^\d+(\.\d+)*$/.test(core)) return null;
  const parts = core.split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}
export function compareVersions(left: string, right: string): number | null {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const leftPart = a[i] ?? 0;
    const rightPart = b[i] ?? 0;
    if (leftPart !== rightPart) return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}
export function versionFromRelease(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const tag = (payload as { tag_name?: unknown }).tag_name;
  if (typeof tag !== "string") return null;
  const version = tag.trim().replace(/^v/i, "");
  return parseVersion(version) ? version : null;
}
