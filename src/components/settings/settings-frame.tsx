"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ApiKeysPanel } from "@/components/profile/api-keys-panel";
import { NotificationPrefsSection } from "@/components/profile/notification-prefs-section";
import { ProfileSection, profileRequest } from "@/components/profile/profile-ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { locales } from "@/i18n/catalogue-config";
import { useI18n } from "@/i18n/client";
import { localeName } from "@/i18n/client-messages";
import type { ProfileApiKey } from "@/lib/profile-contract";
import { shellLabels } from "@/lib/shell-types";

import { DeliverySettings } from "./delivery-settings";

export function SettingsFrame({ children }: { children?: ReactNode }) {
  const t = useTranslations("suiteProfile");
  const shell = useTranslations("shell");
  const { locale, setLocale } = useI18n();
  const labels = shellLabels((key) => shell(key));
  const [keys, setKeys] = useState<ProfileApiKey[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, retry] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry counter starts a fresh request.
  useEffect(() => {
    const controller = new AbortController();
    void profileRequest<{ keys: ProfileApiKey[] }>("/api/profile/api-keys", {
      signal: controller.signal,
    })
      .then(({ keys }) => {
        if (!controller.signal.aborted) setKeys(keys);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [revision]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <h1 className="font-semibold font-serif text-2xl">{t("settingsTitle")}</h1>
      <ProfileSection title={t("appearance")}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium text-sm">{labels.theme}</span>
          <ThemeToggle labels={labels} />
        </div>
        <LocaleSwitcher
          variant="row"
          labels={labels}
          locale={locale}
          locales={locales.map((code) => ({ code, name: localeName(code) }))}
          onLocaleChange={setLocale}
        />
      </ProfileSection>
      <DeliverySettings />
      {keys ? (
        <ApiKeysPanel keys={keys} onChange={setKeys} />
      ) : (
        <ProfileSection title={t("apiKeys")}>
          {error ? (
            <div className="flex items-center justify-between gap-3">
              <p role="alert" className="text-error text-sm">
                {t("error")}
              </p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setError(false);
                  retry((value) => value + 1);
                }}
              >
                {t("retry")}
              </button>
            </div>
          ) : (
            <div role="status" aria-label={t("loading")} className="skeleton h-16 w-full" />
          )}
        </ProfileSection>
      )}
      <NotificationPrefsSection />
      {children}
    </div>
  );
}
