"use client";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { AccountForm } from "@/components/auth/account-form";
import { startOidc, useOidcProvider } from "@/components/auth/oidc-adapter";
import { registrationFields } from "@/components/auth/registration-fields";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { isAccountLogin } from "@/lib/account-login";
export default function SetupPage() {
  const provider = useOidcProvider();
  const t = useTranslations("suiteAuth");
  const registration = useTranslations("registration");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const { user, checked, setupRequired, setup } = useAuth();
  useEffect(() => {
    if (!checked) return;
    if (user) router.replace("/");
    else if (!setupRequired) router.replace("/login");
  }, [checked, user, setupRequired, router]);
  if (!checked || user || !setupRequired) return null;
  return (
    <AccountForm
      title={t("setup")}
      hint={t("setupHint")}
      submitLabel={t("createAccount")}
      oidc={provider ? { providerName: provider, start: () => startOidc() } : undefined}
      fields={registrationFields(t, registration("invalidLogin"))}
      onSubmit={async (values) => {
        if (!isAccountLogin(values.username)) throw new Error(registration("invalidLogin"));
        await setup(values.username, values.email, values.password, locale);
        toast.success(t("accountCreated"));
        router.replace("/login");
      }}
    />
  );
}
