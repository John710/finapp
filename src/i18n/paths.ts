/** Shared locale-aware internal paths, preserving query/hash and avoiding duplicate prefixes. */
import { defaultLocale, localePrefix, locales } from "./catalogue-config";
import { type Locale, supportedLocale } from "./core";
export function localizedPath(locale: Locale, path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  const match = path.match(/^([^?#]*)(.*)$/);
  const pathname = match?.[1] ?? "/";
  const suffix = match?.[2] ?? "";
  const parts = pathname.split("/");
  if (supportedLocale(parts[1], locales)) parts.splice(1, 1);
  const bare = parts.join("/") || "/";
  return `${String(localePrefix) === "never" || locale === defaultLocale ? "" : `/${locale}`}${bare}${suffix}`;
}
