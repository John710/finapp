"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, useState } from "react";
import { AccountForm } from "@/components/auth/account-form";
import { startOidc, useOidcProvider } from "@/components/auth/oidc-adapter";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { api } from "@/lib/api";
import { NEW_PASSWORD_MAX, NEW_PASSWORD_MIN } from "@/lib/profile-contract";

function InviteForm() {
  const t = useTranslations("suiteAuth");
  const locale = useLocale();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { acceptInvite } = useAuth();
  const provider = useOidcProvider();
  const code = params.get("code") ?? "";
  const [state, setState] = useState<"checking" | "valid" | "invalid">("checking");
  useEffect(() => {
    const controller = new AbortController();
    setState("checking");
    void (async () => {
      try {
        if (!code) throw new Error("Missing code");
        await api(`/invite/${encodeURIComponent(code)}`, { signal: controller.signal });
        if (!controller.signal.aborted) setState("valid");
      } catch {
        if (!controller.signal.aborted) setState("invalid");
      }
    })();
    return () => controller.abort();
  }, [code]);
  if (state !== "valid")
    return (
      <p role="status" className="text-sm">
        {t(state === "checking" ? "checkingInvitation" : "invalidInvitation")}
      </p>
    );
  return (
    <AccountForm
      title={t("invite")}
      hint={t("inviteHint")}
      submitLabel={t("accept")}
      oidc={provider ? { providerName: provider, start: () => startOidc(code) } : undefined}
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
        await acceptInvite(code, values.username, values.password, locale);
        toast.success(t("accountCreated"));
        router.replace("/login");
      }}
    />
  );
}
export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <InviteForm />
    </Suspense>
  );
}
