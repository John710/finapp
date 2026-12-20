"use client";

/** FinApp identity and transport adapter for the shared shell controls. */
import { useEffect, useState } from "react";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { SiteFooter } from "@/components/layout/site-footer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { useAuth } from "@/components/providers/auth-provider";
import { normalizeLocale, useI18n } from "@/i18n/client";
import { LOCALES, localeName } from "@/i18n/client-messages";
import { ISSUES_URL, REPOSITORY_URL } from "@/lib/app-version";
import type { ProfileIdentity } from "@/lib/profile-contract";
import { defaultHelpGroups, shellLabels } from "@/lib/shell-types";

function useAccountControls(names: Record<string, string> = {}) {
  const { t, locale, setLocale } = useI18n();
  const { user, signOut } = useAuth();
  const labels = shellLabels((key) => t(`shell.${key}`));
  async function onLocaleChange(next: string) {
    await setLocale(normalizeLocale(next));
  }
  return {
    user,
    labels,
    locale,
    locales: LOCALES.map((code) => ({ code, name: names[code] ?? localeName(code) })),
    onLocaleChange,
    signOut,
  };
}
export function HeaderAccount() {
  const control = useAccountControls();
  const [identity, setIdentity] = useState<ProfileIdentity | null>(null);
  useEffect(() => {
    function refreshIdentity(event: Event) {
      setIdentity((event as CustomEvent<ProfileIdentity>).detail);
    }

    window.addEventListener("suite:profile-updated", refreshIdentity);
    return () => window.removeEventListener("suite:profile-updated", refreshIdentity);
  }, []);
  if (!control.user) return null;
  const updated = identity?.id === control.user.id ? identity : null;
  return (
    <ProfileMenu
      name={
        updated?.displayName ??
        (typeof control.user.display_name === "string"
          ? control.user.display_name
          : control.user.login)
      }
      image={
        updated ? updated.avatarUrl : control.user.avatar_set ? "/api/v1/users/me/avatar" : null
      }
      labels={control.labels}
      locale={control.locale}
      locales={control.locales}
      onLocaleChange={control.onLocaleChange}
      profileHref="/profile"
      settingsHref="/settings"
      repositoryHref={REPOSITORY_URL}
      issuesHref={ISSUES_URL}
      documentationHref={`${REPOSITORY_URL}/blob/main/README${control.locale === "ru" ? ".ru" : ""}.md`}
      helpGroups={defaultHelpGroups(control.labels)}
      onSignOut={control.signOut}
    />
  );
}
export function HeaderLocale({ names }: { names?: Record<string, string> }) {
  const control = useAccountControls(names);
  return (
    <LocaleSwitcher
      labels={control.labels}
      locale={control.locale}
      locales={control.locales}
      onLocaleChange={control.onLocaleChange}
    />
  );
}
export function FooterAdapter() {
  const control = useAccountControls();
  return <SiteFooter name="FinApp" labels={control.labels} versionEndpoint="/api/v1/version" />;
}
