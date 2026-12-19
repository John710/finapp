/** Shared post-authentication redirect validation; applications supply their own landing page. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\s\u0000-\u0020\u007f]/u.test(value)
  )
    return fallback;
  try {
    const base = "https://suite.invalid";
    const url = new URL(value, base);
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}
