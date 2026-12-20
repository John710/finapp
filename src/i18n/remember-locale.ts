import { legacyLocaleKey, localeCookieName, locales } from "./catalogue-config";
import { supportedLocale } from "./core";

type CookieStoreLike = {
  set: (init: {
    name: string;
    value: string;
    path?: string;
    maxAge?: number;
    sameSite?: "lax" | "strict" | "none";
  }) => Promise<void>;
};
/** Persist before navigation; storage is optional and never replaces the server-readable cookie. */
export async function rememberLocale(value: string): Promise<void> {
  const locale = supportedLocale(value, locales);
  if (!locale) throw new Error("Unsupported locale");
  const store = (globalThis as { cookieStore?: CookieStoreLike }).cookieStore;
  let saved = false;
  if (store) {
    try {
      await store.set({
        name: localeCookieName,
        value: locale,
        path: "/",
        maxAge: 31536000,
        sameSite: "lax",
      });
      saved = true;
    } catch {
      /* Older browsers can still use document.cookie. */
    }
  }
  if (!saved) {
    // biome-ignore lint/suspicious/noDocumentCookie: compatibility path when Cookie Store is unavailable
    document.cookie = `${localeCookieName}=${encodeURIComponent(locale)};path=/;max-age=31536000;samesite=lax`;
  }
  if (legacyLocaleKey) {
    try {
      window.localStorage.setItem(legacyLocaleKey, locale);
    } catch {
      /* Browser storage can be disabled. */
    }
  }
}
