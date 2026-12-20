"use client";
import { useTranslations } from "next-intl";
import { useConfirm } from "@/components/providers/confirm-provider";
import { authClient } from "@/lib/auth-client";
import type { ProfileCredentials } from "@/lib/profile-contract";
import { ProfileFeedback, ProfileSection, profileMutation, useProfileTask } from "./profile-ui";
export function LinkedAccountSection({
  credentials,
  profileHref,
  onChange,
}: {
  credentials: ProfileCredentials;
  profileHref: string;
  onChange: (credentials: ProfileCredentials) => void;
}) {
  const t = useTranslations("suiteProfile");
  const task = useProfileTask();
  const confirm = useConfirm();
  async function unlink() {
    if (
      !credentials.oidcAccountId ||
      !(await confirm({ description: t("unlinkConfirm"), danger: true }))
    )
      return;
    await task.run(async () => {
      await profileMutation("/api/profile/credentials", "DELETE", {
        accountId: credentials.oidcAccountId,
      });
      onChange({ ...credentials, oidcLinked: false, oidcAccountId: null });
    }, t("saved"));
  }
  return (
    <ProfileSection title={t("linkedAccount")} hint={t("linkedAccountHint")}>
      <p className="text-sm">
        {credentials.providerName
          ? t(credentials.oidcLinked ? "providerLinked" : "providerNotLinked", {
              provider: credentials.providerName,
            })
          : t("providerUnavailable")}
      </p>
      {credentials.providerName &&
        (credentials.oidcLinked ? (
          <button
            type="button"
            disabled={task.pending || !credentials.hasPassword}
            className="btn btn-outline btn-error btn-sm self-start"
            onClick={() => void unlink()}
          >
            {t("unlink")}
          </button>
        ) : (
          <button
            type="button"
            disabled={task.pending}
            className="btn btn-outline btn-sm self-start"
            onClick={() =>
              void task.run(async () => {
                const result = await authClient.linkSocial({
                  provider: "oidc",
                  callbackURL: profileHref,
                  errorCallbackURL: profileHref,
                });
                if (result.error) throw new Error(t("error"));
              })
            }
          >
            {t("linkProvider")}
          </button>
        ))}
      {credentials.oidcLinked && !credentials.hasPassword && (
        <p className="text-base-content/60 text-sm">{t("lastSignInMethod")}</p>
      )}
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
