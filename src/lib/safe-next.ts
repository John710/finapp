/** Shared post-authentication redirect validation; applications supply their own landing page. */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (
    !value?.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /\s/u.test(value) ||
    [...value].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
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
