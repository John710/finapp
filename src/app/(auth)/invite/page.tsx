"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, useState } from "react";
import { AccountForm } from "@/components/auth/account-form";
import { startOidc, useOidcProvider } from "@/components/auth/oidc-adapter";
import { registrationFields } from "@/components/auth/registration-fields";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { isAccountLogin } from "@/lib/account-login";
import { API_BASE } from "@/lib/api";

function InviteForm() {
  const t = useTranslations("suiteAuth");
  const registration = useTranslations("registration");
  const locale = useLocale();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { acceptInvite } = useAuth();
  const provider = useOidcProvider();
  const code = params.get("code") ?? "";
  const [revision, retry] = useState(0);
  const [state, setState] = useState<
    | "checkingInvitation"
    | "invalidInvitation"
    | "expiredInvitation"
    | "usedInvitation"
    | "invitationUnavailable"
    | { email: string | null }
  >("checkingInvitation");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry counter starts a new check.
  useEffect(() => {
    const controller = new AbortController();
    setState("checkingInvitation");
    void (async () => {
      try {
        if (!code) {
          setState("invalidInvitation");
          return;
        }
        const response = await fetch(`${API_BASE}/invite/${encodeURIComponent(code)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) setState("invalidInvitation");
        else if (response.status === 409) setState("usedInvitation");
        else if (response.status === 410) setState("expiredInvitation");
        else if (!response.ok) setState("invitationUnavailable");
        else {
          const invite: { email: string | null } = await response.json();
          if (!controller.signal.aborted) setState(invite);
        }
      } catch {
        if (!controller.signal.aborted) setState("invitationUnavailable");
      }
    })();
    return () => controller.abort();
  }, [code, revision]);
  if (typeof state === "string")
    return (
      <div className="flex flex-col items-start gap-3">
        <p role={state === "checkingInvitation" ? "status" : "alert"} className="text-sm">
          {t(state)}
        </p>
        {state === "invitationUnavailable" && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => retry(revision + 1)}
          >
            {t("retryInvitation")}
          </button>
        )}
      </div>
    );
  return (
    <AccountForm
      title={t("invite")}
      hint={t("inviteHint")}
      submitLabel={t("accept")}
      oidc={provider ? { providerName: provider, start: () => startOidc(code) } : undefined}
      fields={registrationFields(t, registration("invalidLogin"), state.email ?? undefined)}
      onSubmit={async (values) => {
        if (!isAccountLogin(values.username)) throw new Error(registration("invalidLogin"));
        await acceptInvite(code, values.username, values.email, values.password, locale);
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
