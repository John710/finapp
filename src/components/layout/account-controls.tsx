"use client";

/** FinApp identity and transport adapter for the shared shell controls. */
import { ProfileMenu } from "@/components/layout/profile-menu";
import { SiteFooter } from "@/components/layout/site-footer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ISSUES_URL, REPOSITORY_URL } from "@/lib/app-version";
import { useAuth } from "@/lib/auth";
import { normalizeLocale, useI18n } from "@/i18n/client";
import { LOCALES, localeName } from "@/i18n/client-messages";
import { defaultHelpGroups, shellLabels } from "@/lib/shell-types";

function useAccountControls(names:Record<string,string>={}) {
  const { t, locale, setLocale } = useI18n();
  const { user, reload, signOut } = useAuth();
  const labels = shellLabels((key) => t(`shell.${key}`));
  async function onLocaleChange(next: string) {
    const chosen = normalizeLocale(next);
    if (user && user.language !== chosen) {
      const response = await fetch("/api/v1/users/settings", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: chosen }),
      });
      if (!response.ok) throw new Error("Language preference was not saved");
      await reload();
    }
    await setLocale(chosen);
  }
  return {
    user,
    labels,
    locale,
    locales: LOCALES.map((code) => ({ code, name: names[code]??localeName(code) })),
    onLocaleChange,
    signOut,
  };
}
export function HeaderAccount() {
  const control = useAccountControls();
  if (!control.user) return null;
  return (
    <ProfileMenu
      name={control.user.login}
      image={control.user.avatar_set ? "/api/v1/users/me/avatar" : null}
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
export function HeaderLocale({names}:{names?:Record<string,string>}) {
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
