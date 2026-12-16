/** Shared locale negotiation and catalogue fallback; independent of URL compatibility settings. */
export const FALLBACK_LOCALE = "ru";
export type Locale = string;
export type MessageTree = { [key: string]: string | MessageTree };
export function supportedLocale(
  value: string | null | undefined,
  locales: readonly string[],
): string | undefined {
  if (!value) return undefined;
  const tag = value.trim().toLowerCase();
  return (
    locales.find((locale) => locale.toLowerCase() === tag) ??
    locales.find((locale) => locale.toLowerCase() === tag.split("-")[0])
  );
}
export function negotiateLocale(
  value: string | null | undefined,
  locales: readonly string[],
  fallback = FALLBACK_LOCALE,
): string {
  const ranges = (value ?? "").split(",").map((part, index) => {
    const [range, ...parameters] = part.trim().split(";");
    const parameter = parameters.find((item) => item.trim().startsWith("q="));
    const quality = parameter === undefined ? 1 : Number(parameter.trim().slice(2));
    return {
      range,
      quality: Number.isFinite(quality) && quality >= 0 && quality <= 1 ? quality : 0,
      index,
    };
  });
  const excluded = new Set(
    ranges.filter((item) => item.quality === 0).map((item) => supportedLocale(item.range, locales)),
  );
  for (const item of ranges.sort(
    (left, right) => right.quality - left.quality || left.index - right.index,
  )) {
    if (item.quality === 0) continue;
    const match =
      item.range === "*"
        ? locales.find((locale) => !excluded.has(locale))
        : supportedLocale(item.range, locales);
    if (match && !excluded.has(match)) return match;
  }
  return supportedLocale(fallback, locales) ?? locales[0] ?? FALLBACK_LOCALE;
}
export function resolveLocale({
  explicit,
  cookie,
  referer,
  acceptLanguage,
  locales,
  fallback = FALLBACK_LOCALE,
}: {
  explicit?: string | null;
  cookie?: string | null;
  referer?: string | null;
  acceptLanguage?: string | null;
  locales: readonly string[];
  fallback?: string;
}): string {
  const chosen = supportedLocale(explicit, locales) ?? supportedLocale(cookie, locales);
  if (chosen) return chosen;
  if (referer) {
    try {
      const match = supportedLocale(new URL(referer).pathname.split("/")[1], locales);
      if (match) return match;
    } catch {
      /* Malformed referrers do not block header negotiation. */
    }
  }
  return negotiateLocale(acceptLanguage, locales, fallback);
}
function section(value: unknown): value is MessageTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function withFallback(base: MessageTree, override: MessageTree): MessageTree {
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (section(value)) result[key] = withFallback(section(result[key]) ? result[key] : {}, value);
    else if (typeof value === "string" && value.trim() !== "") result[key] = value;
  }
  return result;
}
export function messageFallback({ key }: { key: string }): string {
  return key.split(".").at(-1) ?? key;
}
