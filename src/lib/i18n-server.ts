/**
 * FinApp — server-side messages for API error bodies (the backend catalogue).
 *
 * Transitional location: until the messages unification (stage 5) the
 * catalogues still live in backend/locales; this reader looks there first,
 * then in ./messages (their future home at the repo root layout). The lookup
 * and fallback rules are the former backend service's, unchanged.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { env } from "./env.ts";

function localesDir(): string {
  const candidates = [
    path.join(process.cwd(), "backend", "locales"),
    path.join(process.cwd(), "messages"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0] as string;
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
    // fallback to en
    if (lang !== "en") return loadLocale("en");
    return {};
  }
}

function fallbackForKey(key: string): string {
  // Return a human-readable placeholder instead of the raw dot-separated key
  const last = key.split(".").pop();
  if (!last) return key;
  return last.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The catalogue missing keys fall back to, as in the web app and the other projects. */
const BASE_LANG = "en";

function lookupString(locale: Catalogue, key: string): string | undefined {
  let value: unknown = locale;
  for (const k of key.split(".")) {
    value = (value as Catalogue | undefined)?.[k];
    if (value === undefined) return undefined;
  }
  return typeof value === "string" ? value : undefined;
}

export function t(
  key: string,
  params: Record<string, string | number> = {},
  lang: string = BASE_LANG,
): string {
  const text = lookupString(loadLocale(lang), key) ?? lookupString(loadLocale(BASE_LANG), key);
  if (text === undefined) return fallbackForKey(key);
  return text.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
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

/** The caller's language from the request: explicit body field, then Accept-Language. */
export function getReqLang(headers: Headers, bodyLanguage?: string): string {
  return (
    bodyLanguage ||
    headers.get("accept-language")?.split(",")[0]?.slice(0, 2) ||
    env.DEFAULT_LANG ||
    "en"
  );
}

/** The languages this build ships, discovered from the catalogues on disk (as the web app does). */
export function getSupportedLocales(): string[] {
  return readdirSync(localesDir())
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .sort();
}
