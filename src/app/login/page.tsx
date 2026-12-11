"use client";

/**
 * FinApp web — the sign-in page.
 *
 * One form: the login, the password and, when the account has two-factor authentication, the code
 * that appears after the first attempt (the API answers `totp_required`).
 */

import { Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";

function LoginForm() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const { user, checked, setupRequired, signIn } = useAuth();

  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oidc, setOidc] = useState<{ enabled: boolean; providerName: string } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const config = await api<{ oidcEnabled?: boolean; oidcProviderName?: string | null }>(
          "/config/public",
        );
        if (active && config.oidcEnabled) {
          setOidc({ enabled: true, providerName: config.oidcProviderName ?? "OIDC" });
        }
      } catch {
        // No OIDC button when the public config cannot be read.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const redirect = params.get("redirect") ?? "/";

  // Somebody already signed in, or an instance that still waits for its first user.
  useEffect(() => {
    if (!checked) return;
    if (setupRequired) router.replace("/register");
    else if (user) router.replace(redirect);
  }, [checked, setupRequired, user, redirect, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await signIn(login, password, needsTotp ? totpCode : undefined);
      router.replace(redirect);
    } catch (err) {
      const apiError = err as { totp_required?: boolean; message?: string };
      if (apiError?.totp_required) {
        setNeedsTotp(true);
        setError(t("auth.totp_required"));
      } else {
        setError(apiError?.message ?? t("errors.unexpected"));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-box border border-base-300 bg-base-100 p-6 shadow-lg">
        <div className="mb-6 flex flex-col items-center gap-2">
          <Wallet className="size-8 text-primary" />
          <h1 className="font-semibold font-serif text-2xl">FinApp</h1>
          <p className="text-base-content/60 text-sm">{t("auth.login_subtitle")}</p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("auth.username")}</span>
            <input
              className="input w-full"
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              autoComplete="username"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("auth.password")}</span>
            <input
              className="input w-full"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {needsTotp && (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("settings.totp_code")}</span>
              <input
                className="input w-full"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
          )}

          {error && <p className="text-error text-sm">{error}</p>}

          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? t("common.loading") : t("auth.submit")}
          </button>
        </form>

        {oidc?.enabled && (
          <a href="/api/v1/auth/oidc/start" className="btn btn-outline mt-3 w-full">
            {t("auth.oidc_sign_in", { provider: oidc.providerName })}
          </a>
        )}

        {setupRequired && (
          <p className="mt-4 text-center text-sm">
            <Link href="/setup" className="link">
              {t("auth.setup")}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams needs a boundary; the page itself is a static file.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
