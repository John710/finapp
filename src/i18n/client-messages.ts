"use client";
/** Synchronous non-React callers use the same ICU formatter, catalogue fallback and cookie as the provider. */
import { createTranslator } from "next-intl";
import { localeCookieName } from "./catalogue-config";
import {
  FALLBACK_LOCALE,
  type MessageTree,
  messageFallback,
  supportedLocale,
  withFallback,
} from "./core";

declare const require: {
  context: (
    path: string,
    deep: boolean,
    filter: RegExp,
  ) => { keys(): string[]; (id: string): unknown };
};
const context = require.context("../../messages", false, /\.json$/);
const catalogues: Record<string, MessageTree> = {};
for (const file of context.keys()) {
  const imported = context(file) as { default?: MessageTree };
  catalogues[file.replace(/^\.\//, "").replace(/\.json$/, "")] =
    imported.default ?? (imported as MessageTree);
}
export const LOCALES = Object.keys(catalogues).sort();
export function localeName(code: string): string {
  const section = catalogues[code]?.locale;
  return typeof section === "object" && typeof section.name === "string" ? section.name : code;
}
export function normalizeLocale(value: string | null | undefined): string {
  return supportedLocale(value, LOCALES) ?? FALLBACK_LOCALE;
}
const translators = new Map<string, ReturnType<typeof createTranslator>>();
export function translate(
  locale: string,
  key: string,
  values?: Record<string, string | number>,
): string {
  const chosen = normalizeLocale(locale);
  let translator = translators.get(chosen);
  if (!translator) {
    translator = createTranslator({
      locale: chosen,
      messages: withFallback(catalogues[FALLBACK_LOCALE] ?? {}, catalogues[chosen] ?? {}),
      getMessageFallback: messageFallback,
    });
    translators.set(chosen, translator);
  }
  return translator(key, values);
}
export function browserLocale(): string {
  const cookie =
    typeof document === "undefined"
      ? undefined
      : document.cookie
          .split(";")
          .map((value) => value.trim())
          .find((value) => value.startsWith(`${localeCookieName}=`))
          ?.slice(localeCookieName.length + 1);
  return normalizeLocale(cookie);
}
