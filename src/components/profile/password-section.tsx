"use client";
import { useTranslations } from "next-intl";
import type { FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { NEW_PASSWORD_MIN, NEW_PASSWORD_MAX } from "@/lib/profile-contract";
import { AuthFieldInput } from "@/components/auth/account-form";
import { ProfileSection, ProfileFeedback, useProfileTask } from "./profile-ui";
export function PasswordSection({ hasPassword }: { hasPassword: boolean }) {
  const t = useTranslations("suiteProfile");
  const task = useProfileTask();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (data.get("newPassword") !== data.get("passwordConfirm")) {
      task.setError(t("passwordsDiffer"));
      return;
    }
    void task.run(async () => {
      const result = await authClient.changePassword({
        currentPassword: String(data.get("currentPassword") ?? ""),
        newPassword: String(data.get("newPassword") ?? ""),
        revokeOtherSessions: true,
      });
      if (result.error) throw new Error(t("passwordFailed"));
      form.reset();
    }, t("passwordChanged"));
  }
  return (
    <ProfileSection title={t("password")} hint={t("passwordHint")}>
      {hasPassword ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset disabled={task.pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <AuthFieldInput
              field={{
                name: "currentPassword",
                label: t("currentPassword"),
                type: "password",
                autoComplete: "current-password",
                required: true,
              }}
            />
            <AuthFieldInput
              field={{
                name: "newPassword",
                label: t("newPassword"),
                type: "password",
                autoComplete: "new-password",
                required: true,
                minLength: NEW_PASSWORD_MIN,
                maxLength: NEW_PASSWORD_MAX,
              }}
            />
            <AuthFieldInput
              field={{
                name: "passwordConfirm",
                label: t("confirmPassword"),
                type: "password",
                autoComplete: "new-password",
                required: true,
                minLength: NEW_PASSWORD_MIN,
                maxLength: NEW_PASSWORD_MAX,
              }}
            />
          </fieldset>
          <button type="submit" disabled={task.pending} className="btn btn-primary self-start">
            {t("changePassword")}
          </button>
        </form>
      ) : (
        <p className="text-base-content/60 text-sm">{t("passwordless")}</p>
      )}
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
