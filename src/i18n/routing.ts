/** Shared next-intl routing runtime; legacy public URL representation is adapter data. */
import { defineRouting } from "next-intl/routing";
import { defaultLocale, localeCookieName, localePrefix, locales } from "./catalogue-config";

export { defaultLocale, localeCookieName, localePrefix, locales } from "./catalogue-config";
export type { Locale } from "./core";
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix,
  localeCookie: { name: localeCookieName, maxAge: 31536000, sameSite: "lax" },
  localeDetection: true,
});
