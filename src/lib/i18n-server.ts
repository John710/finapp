import { createTranslator } from "next-intl";
/**
 * FinApp — server-side messages for API error bodies, read from the single
 * catalogue in src/locales (the web catalogue; the image copies it to
 * ./messages beside the server). Locale negotiation and the Russian fallback
 * come from the shared suite core (src/i18n/core.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  FALLBACK_LOCALE,
  messageFallback,
  resolveLocale,
  supportedLocale,
  withFallback,
  type MessageTree,
} from "@/i18n/core";

function localesDir(): string {
  return path.join(process.cwd(), "messages");
}

type Catalogue = Record<string, unknown>;
const caches = new Map<string, Catalogue>();

function loadLocale(lang: string): Catalogue {
  const cached = caches.get(lang);
  if (cached) return cached;
  try {
    const data = JSON.parse(
      readFileSync(path.join(localesDir(), `${lang}.json`), "utf8"),
    ) as Catalogue;
    caches.set(lang, data);
    return data;
  } catch {
    if (lang !== FALLBACK_LOCALE) return loadLocale(FALLBACK_LOCALE);
    return {};
  }
}

/** The catalogue missing keys fall back to: Russian is the suite base language. */
const BASE_LANG = FALLBACK_LOCALE;

const translators = new Map<string, ReturnType<typeof createTranslator>>();
export function t(
  key: string,
  params: Record<string, string | number> = {},
  lang: string = BASE_LANG,
): string {
  const locale = supportedLocale(lang, getSupportedLocales()) ?? FALLBACK_LOCALE;
  let translate = translators.get(locale);
  if (!translate) {
    translate = createTranslator({
      locale,
      messages: withFallback(
        loadLocale(FALLBACK_LOCALE) as MessageTree,
        loadLocale(locale) as MessageTree,
      ),
      getMessageFallback: messageFallback,
    });
    translators.set(locale, translate);
  }
  return translate(key, params);
}

/** The stable machine code of a message key: "errors.invalid_credentials" -> "INVALID_CREDENTIALS". */
export function errorCode(key: string): string {
  const tail = key.split(".").pop() ?? key;
  return tail.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
}

/** The uniform error body: a stable code plus the localized message. */
export function errorBody(
  key: string,
  params: Record<string, string | number>,
  lang: string,
): { error: string; message: string } {
  return { error: errorCode(key), message: t(key, params, lang) };
}

/** The caller's language: explicit body field, cookie, localized referrer, Accept-Language, Russian. */
export function getReqLang(headers: Headers, bodyLanguage?: string): string {
  const cookie = headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("finapp.locale="))
    ?.slice("finapp.locale=".length);
  return resolveLocale({
    explicit: bodyLanguage,
    cookie,
    referer: headers.get("referer"),
    acceptLanguage: headers.get("accept-language"),
    locales: getSupportedLocales(),
  });
}

let supportedLocales: string[] | undefined;

/** The languages this build ships, discovered from the catalogues on disk (as the web app does). */
export function getSupportedLocales(): string[] {
  supportedLocales ??= readdirSync(localesDir())
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .sort();
  return supportedLocales;
}
