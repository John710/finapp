"use client";

/**
 * FinApp web — localization.
 *
 * Every JSON file in src/locales is a language, picked up here with a webpack context, so adding
 * a language is dropping one translated file in (with its own locale.name) — no code change, the
 * same rule as in familee/HomeHub. Missing keys fall back to the base catalogue, then to the key.
 * The language is a client preference (localStorage "lang", as before) and the account's own
 * language is applied after sign-in.
 */

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";

/** The webpack context type `require.context` needs; @types/node has no signature for it. */
declare const require: {
  context: (
    path: string,
    deep: boolean,
    filter: RegExp,
  ) => { keys(): string[]; (id: string): unknown };
};

const context = require.context("../locales", false, /\.json$/);
const MESSAGES: Record<string, unknown> = {};
for (const key of context.keys()) {
  const code = key.replace(/^\.\//, "").replace(/\.json$/, "");
  const loaded = context(key) as { default?: unknown } | unknown;
  MESSAGES[code] = (loaded as { default?: unknown }).default ?? loaded;
}

export const LOCALES: string[] = Object.keys(MESSAGES).sort();
export type Locale = string;

/** The catalogue missing keys fall back to. */
export const BASE_LOCALE: Locale = "en" in MESSAGES ? "en" : (LOCALES[0] ?? "en");
/** The interface language of a fresh browser. */
export const DEFAULT_LOCALE: Locale = "ru" in MESSAGES ? "ru" : BASE_LOCALE;

/** A stored or chosen code, if this build ships it; otherwise the default language. */
export function normalizeLocale(value: string | null | undefined): Locale {
  return value && value in MESSAGES ? value : DEFAULT_LOCALE;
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

/** The text of `key` in `locale`, falling back to the base catalogue and then to the key itself. */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const text = lookup(MESSAGES[locale], key) ?? lookup(MESSAGES[BASE_LOCALE], key) ?? key;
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

  // The language is a browser preference, kept under the key the Vue app used.
  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored) setLocale(normalizeLocale(stored));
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
