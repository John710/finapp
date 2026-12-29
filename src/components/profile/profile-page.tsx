"use client";
import { useLocale, useTranslations } from "next-intl";
/** Shared profile composition and resource lifecycle; domain account data is served through normalized adapters. */
import { type ReactNode, useEffect, useState } from "react";
import { AccountMailForm } from "@/components/auth/account-mail-form";
import { localizedPath } from "@/i18n/paths";
import type { ProfileCredentials, ProfileIdentity, ProfileSession } from "@/lib/profile-contract";
import { IdentitySection } from "./identity-section";
import { LinkedAccountSection } from "./linked-account";
import { PasswordSection } from "./password-section";
import { profileRequest } from "./profile-ui";
import { SessionsSection } from "./sessions-section";
import { TwoFactorSection } from "./two-factor-section";
export function ProfilePage({
  role,
  signInPath = "/sign-in",
  children,
}: {
  role: string;
  signInPath?: string;
  children?: ReactNode;
}) {
  const t = useTranslations("suiteProfile");
  const locale = useLocale();
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<{
    identity: ProfileIdentity;
    credentials: ProfileCredentials;
    sessions: ProfileSession[];
    reauthenticationRequired?: boolean;
  } | null>(null);
  const [error, setError] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry counter starts a fresh request.
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    void (async () => {
      try {
        const [identity, credentials, list] = await Promise.all([
          profileRequest<ProfileIdentity>("/api/profile/identity", { signal: controller.signal }),
          profileRequest<ProfileCredentials>("/api/profile/credentials", {
            signal: controller.signal,
          }),
          profileRequest<{ sessions: ProfileSession[]; reauthenticationRequired?: boolean }>(
            "/api/profile/session-list",
            {
              signal: controller.signal,
            },
          ),
        ]);
        if (!controller.signal.aborted) setData({ identity, credentials, ...list });
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [retry]);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <div>
        <h1 className="font-semibold font-serif text-2xl">{t("title")}</h1>
        <p className="mt-1 text-base-content/60 text-sm">{t("subtitle")}</p>
      </div>
      {error ? (
        <div role="alert" className="flex items-center justify-between gap-3">
          <p className="text-error text-sm">{t("error")}</p>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setRetry((value) => value + 1)}
          >
            {t("retry")}
          </button>
        </div>
      ) : !data ? (
        <div role="status" aria-label={t("loading")} className="flex flex-col gap-4">
          <div className="skeleton h-64 w-full" />
          <div className="skeleton h-44 w-full" />
          <div className="skeleton h-44 w-full" />
        </div>
      ) : (
        <>
          <IdentitySection
            identity={data.identity}
            onChange={(identity) =>
              setData((current) => (current ? { ...current, identity } : current))
            }
            role={role}
            usernameRequired={data.credentials.hasPassword && Boolean(data.identity.username)}
          />
          <AccountMailForm mode="change" />
          <PasswordSection hasPassword={data.credentials.hasPassword} />
          <TwoFactorSection
            enabled={data.credentials.twoFactorEnabled}
            hasPassword={data.credentials.hasPassword}
            onChange={(twoFactorEnabled) =>
              setData((current) =>
                current
                  ? { ...current, credentials: { ...current.credentials, twoFactorEnabled } }
                  : current,
              )
            }
          />
          <LinkedAccountSection
            credentials={data.credentials}
            profileHref={localizedPath(locale, "/profile")}
            onChange={(credentials) =>
              setData((current) => (current ? { ...current, credentials } : current))
            }
          />
          <SessionsSection
            sessions={data.sessions}
            reauthenticationRequired={data.reauthenticationRequired}
            onChange={(sessions) =>
              setData((current) => (current ? { ...current, sessions } : current))
            }
            onCurrentRevoked={() => window.location.assign(localizedPath(locale, signInPath))}
          />
        </>
      )}
      {children}
    </div>
  );
}
