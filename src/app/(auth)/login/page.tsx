"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
/** FinApp session transport for the shared credential form. */
import { Suspense, useEffect } from "react";
import { CredentialForm } from "@/components/auth/account-form";
import { AccountMailForm } from "@/components/auth/account-mail-form";
import { startOidc, useOidcProvider } from "@/components/auth/oidc-adapter";
import { useAuth } from "@/components/providers/auth-provider";
import { safeNextPath } from "@/lib/safe-next";

function LoginForm() {
  const t = useTranslations("suiteAuth");
  const router = useRouter();
  const params = useSearchParams();
  const { user, checked, setupRequired, signIn } = useAuth();
  const provider = useOidcProvider();
  const redirect = safeNextPath(params.get("redirect"));
  useEffect(() => {
    if (!checked) return;
    if (setupRequired) router.replace("/setup");
    else if (user) router.replace(redirect);
  }, [checked, setupRequired, user, redirect, router]);
  return (
    <>
      <CredentialForm
        identifierLabel={t("emailOrUsername")}
        initialError={params.get("error") ? t("oidcFailed") : null}
        oidc={provider ? { providerName: provider, start: () => startOidc() } : undefined}
        authenticate={async (credentials, verification) => {
          try {
            await signIn(
              credentials.identifier,
              credentials.password,
              verification && !verification.backup ? verification.code : undefined,
              verification?.backup ? verification.code : undefined,
              verification?.trustDevice,
            );
          } catch (error) {
            const failure = error as { totp_required?: boolean; status?: number };
            if (failure.totp_required) return true;
            throw new Error(
              verification
                ? t("verificationFailed")
                : failure.status === 429
                  ? t("tooManyAttempts")
                  : t("invalidCredentials"),
            );
          }
          router.replace(redirect);
          router.refresh();
          return false;
        }}
      />
      <AccountMailForm mode="recover" />
    </>
  );
}
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
