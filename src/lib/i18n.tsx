"use client";

/**
 * FinApp — localization.
 *
 * Every JSON file in src/locales is a language, picked up here with a webpack context, so adding
 * a language is dropping one translated file in (with its own locale.name) — no code change, the
 * same rule as in familee/HomeHub. Missing keys fall back per key to the suite base catalogue
 * (src/i18n/core.ts), then to the key.
 * The language is a client preference (localStorage "lang", as before) and the account's own
 * language is applied after sign-in.
 */

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import {
  FALLBACK_LOCALE,
  type MessageTree,
  messageFallback,
  negotiateLocale,
  supportedLocale,
  withFallback,
} from "@/i18n/core";

/** The webpack context type `require.context` needs; @types/node has no signature for it. */
declare const require: {
  context: (
    path: string,
    deep: boolean,
    filter: RegExp,
  ) => { keys(): string[]; (id: string): unknown };
};

const context = require.context("../locales", false, /\.json$/);
const MESSAGES: Record<string, MessageTree> = {};
for (const key of context.keys()) {
  const code = key.replace(/^\.\//, "").replace(/\.json$/, "");
  const loaded = context(key) as { default?: unknown } | unknown;
  MESSAGES[code] = ((loaded as { default?: unknown }).default ?? loaded) as MessageTree;
}

export const LOCALES: string[] = Object.keys(MESSAGES).sort();
export type Locale = string;

/** The catalogue missing keys fall back to (the suite base language). */
export const BASE_LOCALE: Locale =
  supportedLocale(FALLBACK_LOCALE, LOCALES) ?? LOCALES[0] ?? FALLBACK_LOCALE;
/** The interface language of a fresh browser. */
export const DEFAULT_LOCALE: Locale = BASE_LOCALE;

const MERGED: Record<string, MessageTree> = {};
for (const code of LOCALES) {
  MERGED[code] =
    code === BASE_LOCALE ? MESSAGES[code] : withFallback(MESSAGES[BASE_LOCALE], MESSAGES[code]);
}

/** A stored or chosen code, if this build ships it; otherwise the default language. */
export function normalizeLocale(value: string | null | undefined): Locale {
  return supportedLocale(value, LOCALES) ?? DEFAULT_LOCALE;
}

function lookup(messages: unknown, key: string): string | undefined {
  let current: unknown = messages;
  for (const part of key.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

/** The language's own name for itself (locale.name in its file), for the language pickers. */
export function localeName(code: string): string {
  return lookup(MESSAGES[code], "locale.name") ?? code;
}

/** The text of `key` in `locale`, falling back to the base catalogue and then to the key. */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const text =
    lookup(MERGED[normalizeLocale(locale)], key) ??
    lookup(MESSAGES[BASE_LOCALE], key) ??
    messageFallback({ key });
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export type Translator = (key: string, vars?: Record<string, string | number>) => string;

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Translator;
}

const I18nContext = createContext<I18nValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);

  // The language is a browser preference, kept under the key the Vue app used; a fresh
  // browser follows the same Accept-Language negotiation as the server.
  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored) {
      setLocale(normalizeLocale(stored));
      return;
    }
    const languages = navigator.languages?.join(",") ?? navigator.language;
    setLocale(negotiateLocale(languages, LOCALES, DEFAULT_LOCALE));
  }, []);

  useEffect(() => {
    window.localStorage.setItem("lang", locale);
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback<Translator>((key, vars) => translate(locale, key, vars), [locale]);

  return <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

/** `t` alone, for a component that does not need the language. */
export function useT(): Translator {
  return useContext(I18nContext).t;
}
