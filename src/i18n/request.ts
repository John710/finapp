/** Shared next-intl request runtime. URL defaults and domain time-zone settings are adapter data. */
import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import {
  FALLBACK_LOCALE,
  type MessageTree,
  messageFallback,
  resolveLocale,
  withFallback,
} from "./core";
import { localeCookieName, routing } from "./routing";
import { preferredLocale, requestSettings } from "./settings";

async function loadMessages(locale: string): Promise<MessageTree> {
  const imported = (await import(`../../messages/${locale}.json`)) as { default: MessageTree };
  return imported.default;
}
export default getRequestConfig(async ({ requestLocale, locale: explicitLocale }) => {
  const requested = await requestLocale;
  const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
  const locale = resolveLocale({
    explicit: explicitLocale ?? requested ?? (await preferredLocale(requestHeaders)),
    cookie: store.get(localeCookieName)?.value,
    acceptLanguage: requestHeaders.get("accept-language"),
    locales: routing.locales,
  });
  const base = await loadMessages(FALLBACK_LOCALE);
  const messages =
    locale === FALLBACK_LOCALE ? base : withFallback(base, await loadMessages(locale));
  return {
    locale,
    messages,
    ...requestSettings,
    onError(error) {
      if (error.code === "MISSING_MESSAGE") {
        if (process.env.NODE_ENV !== "production")
          console.warn(`[i18n] no translation: ${error.message}`);
        return;
      }
      console.error(error);
    },
    getMessageFallback: messageFallback,
  };
});
