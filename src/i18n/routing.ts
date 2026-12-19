/** Shared next-intl routing runtime; legacy public URL representation is adapter data. */
import { defineRouting } from "next-intl/routing";
import { locales, defaultLocale, localeCookieName, localePrefix } from "./catalogue-config";
export { locales, defaultLocale, localeCookieName, localePrefix } from "./catalogue-config";
export type { Locale } from "./core";
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix,
  localeCookie: { name: localeCookieName, maxAge: 31536000, sameSite: "lax" },
  localeDetection: true,
});
