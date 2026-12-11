"use client";

/**
 * FinApp web — the invitation page.
 *
 * The administrator hands out a link (`/invite?code=...`); the person behind it creates their own
 * account here, and signs in afterwards with the usual form. The code is checked before the form is
 * drawn, so an expired link says so at once.
 */

import { UserPlus, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, Suspense, useEffect, useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { Skeleton } from "@/components/skeleton";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LOCALES, localeName, normalizeLocale, useI18n } from "@/lib/i18n";

function InviteForm() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { acceptInvite } = useAuth();

  const code = params.get("code") ?? "";
  const [state, setState] = useState<"checking" | "valid" | "invalid">("checking");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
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

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!code) {
        setState("invalid");
        return;
      }
      try {
        await api(`/invite/${encodeURIComponent(code)}`);
        if (active) setState("valid");
      } catch {
        if (active) setState("invalid");
      }
    })();
    return () => {
      active = false;
    };
  }, [code]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t("auth.password_mismatch"));
      return;
    }
    setPending(true);
    try {
      await acceptInvite(code, login, password, locale);
      toast.success(t("invite.created"));
      router.replace("/login");
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-box border border-base-300 bg-base-100 p-6 shadow-lg">
        <div className="mb-6 flex flex-col items-center gap-2">
          <Wallet className="size-8 text-primary" />
          <h1 className="font-semibold font-serif text-2xl">{t("invite.title")}</h1>
          <p className="text-center text-base-content/60 text-sm">{t("invite.subtitle")}</p>
        </div>

        {state === "checking" && (
          <div className="flex flex-col items-center gap-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        )}

        {state === "invalid" && (
          <div className="flex flex-col items-center gap-3">
            <p className="text-center text-error text-sm">{t("invite.invalid")}</p>
            <Link href="/login" className="link text-sm">
              {t("auth.login")}
            </Link>
          </div>
        )}

        {state === "valid" && (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("auth.username")}</span>
              <input
                className="input w-full"
                value={login}
                onChange={(event) => setLogin(event.target.value)}
                autoComplete="username"
                minLength={3}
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
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("auth.confirm_password")}</span>
              <input
                className="input w-full"
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("auth.language")}</span>
              <select
                className="select w-full"
                value={locale}
                onChange={(event) => setLocale(normalizeLocale(event.target.value))}
              >
                {LOCALES.map((item) => (
                  <option key={item} value={item}>
                    {localeName(item)}
                  </option>
                ))}
              </select>
            </label>

            {error && <p className="text-error text-sm">{error}</p>}

            <button type="submit" className="btn btn-primary" disabled={pending}>
              <UserPlus className="size-4" />
              {pending ? t("common.loading") : t("invite.accept")}
            </button>
          </form>
        )}

        {state === "valid" && oidc?.enabled && (
          <a
            href={`/api/v1/auth/oidc/start?invite=${encodeURIComponent(code)}`}
            className="btn btn-outline mt-3 w-full"
          >
            {t("auth.oidc_sign_in", { provider: oidc.providerName })}
          </a>
        )}
      </div>
    </div>
  );
}

export default function InvitePage() {
  // useSearchParams needs a boundary; the page itself is a static file.
  return (
    <Suspense fallback={null}>
      <InviteForm />
    </Suspense>
  );
}
