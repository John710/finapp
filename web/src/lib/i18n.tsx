"use client";

/**
 * FinApp web — localization.
 *
 * The two message files are the ones the Vue app already shipped (they are complete and kept in
 * sync by a parity test), so the rewrite does not start with a translation debt. The language is a
 * client preference (localStorage "lang", as before) and the account's own language is applied
 * after sign-in.
 */

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import en from "@/locales/en.json";
import ru from "@/locales/ru.json";

export const LOCALES = ["ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];

const MESSAGES: Record<Locale, unknown> = { ru, en };

function lookup(messages: unknown, key: string): string | undefined {
  let current: unknown = messages;
  for (const part of key.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

/** The text of `key` in `locale`, falling back to English and then to the key itself. */
export function translate(
  locale: Locale,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const text = lookup(MESSAGES[locale], key) ?? lookup(MESSAGES.en, key) ?? key;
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
  locale: "ru",
  setLocale: () => {},
  t: (key) => key,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>("ru");

  // The language is a browser preference, kept under the key the Vue app used.
  useEffect(() => {
    const stored = window.localStorage.getItem("lang");
    if (stored === "ru" || stored === "en") setLocale(stored);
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
