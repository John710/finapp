"use client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { AccountForm } from "@/components/auth/account-form";
import { startOidc, useOidcProvider } from "@/components/auth/oidc-adapter";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { NEW_PASSWORD_MAX, NEW_PASSWORD_MIN } from "@/lib/profile-contract";
export default function SetupPage() {
  const provider = useOidcProvider();
  const t = useTranslations("suiteAuth");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const { user, checked, setupRequired, setup } = useAuth();
  useEffect(() => {
    if (!checked) return;
    if (user) router.replace("/");
    else if (!setupRequired) router.replace("/login");
  }, [checked, user, setupRequired, router]);
  return (
    <AccountForm
      title={t("setup")}
      hint={t("setupHint")}
      submitLabel={t("createAccount")}
      oidc={provider ? { providerName: provider, start: () => startOidc() } : undefined}
      fields={[
        {
          name: "username",
          label: t("username"),
          autoComplete: "username",
          required: true,
          minLength: 3,
        },
        {
          name: "password",
          label: t("password"),
          type: "password",
          autoComplete: "new-password",
          required: true,
          minLength: NEW_PASSWORD_MIN,
          maxLength: NEW_PASSWORD_MAX,
        },
        {
          name: "passwordConfirm",
          label: t("passwordConfirm"),
          type: "password",
          autoComplete: "new-password",
          required: true,
          minLength: NEW_PASSWORD_MIN,
          maxLength: NEW_PASSWORD_MAX,
        },
      ]}
      onSubmit={async (values) => {
        await setup(values.username, values.password, locale);
        toast.success(t("accountCreated"));
        router.replace("/login");
      }}
    />
  );
}
