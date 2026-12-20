"use client";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
/** Shared locale control delegates ICU rendering to next-intl and persists the actual account preference. */
import { useCallback } from "react";
import { locales } from "./catalogue-config";
import { FALLBACK_LOCALE, type Locale, supportedLocale } from "./core";
import { localizedPath } from "./paths";
import { rememberLocale } from "./remember-locale";

export type { Locale } from "./core";
export type Translator = (key: string, values?: Record<string, string | number>) => string;
export function normalizeLocale(value: string | null | undefined): Locale {
  return supportedLocale(value, locales) ?? FALLBACK_LOCALE;
}
export function useI18n() {
  const locale = useLocale();
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const setLocale = useCallback(
    async (next: string) => {
      const chosen = normalizeLocale(next);
      const response = await fetch("/api/profile/identity", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredLocale: chosen }),
      });
      if (!response.ok && response.status !== 401) {
        const error = await response.json().catch(() => ({}));
        throw new Error(
          typeof error.message === "string" ? error.message : t("suiteProfile.error"),
        );
      }
      await rememberLocale(chosen);
      router.replace(
        localizedPath(chosen, `${pathname}${window.location.search}${window.location.hash}`),
        { scroll: false },
      );
      router.refresh();
    },
    [pathname, router, t],
  );
  return { locale, t, setLocale };
}
export function useT(): Translator {
  return useTranslations() as Translator;
}
