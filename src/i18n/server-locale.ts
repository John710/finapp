/** Shared API locale resolution: explicit supported language, cookie, localized referrer, browser, Russian. */
import { cookies, headers } from "next/headers";
import { resolveLocale } from "./core";
import { localeCookieName, routing } from "./routing";
export async function resolveServerLocale(explicit?: string): Promise<string> {
  const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
  return resolveLocale({
    explicit,
    cookie: store.get(localeCookieName)?.value,
    referer: requestHeaders.get("referer"),
    acceptLanguage: requestHeaders.get("accept-language"),
    locales: routing.locales,
  });
}
