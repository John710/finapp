"use client";

/**
 * FinApp web — the first run.
 *
 * The instance has no account yet, so the person in front of it creates the administrator. There is
 * no public sign-up afterwards: everybody else joins through an invitation link (`/invite?code=...`),
 * exactly as in HomeHub and Familee.
 */

import { Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { useAuth } from "@/lib/auth";
import { LOCALES, useI18n } from "@/lib/i18n";

const NAMES: Record<string, string> = { ru: "Русский", en: "English" };

export default function SetupPage() {
  const { t, locale, setLocale } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { user, checked, setupRequired, setup } = useAuth();

  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // An instance that already has its account shows the sign-in page instead.
  useEffect(() => {
    if (!checked) return;
    if (user) router.replace("/");
    else if (!setupRequired) router.replace("/login");
  }, [checked, user, setupRequired, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password !== confirm) {
      setError(t("auth.password_mismatch"));
      return;
    }
    setPending(true);
    try {
      await setup(login, password, locale);
      toast.success(t("auth.account_created"));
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
          <h1 className="font-semibold font-serif text-2xl">{t("auth.setup")}</h1>
          <p className="text-center text-base-content/60 text-sm">{t("auth.setup_subtitle")}</p>
        </div>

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
              onChange={(event) => setLocale(event.target.value === "en" ? "en" : "ru")}
            >
              {LOCALES.map((item) => (
                <option key={item} value={item}>
                  {NAMES[item]}
                </option>
              ))}
            </select>
          </label>

          {error && <p className="text-error text-sm">{error}</p>}

          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? t("common.loading") : t("auth.create")}
          </button>
        </form>

        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="link">
            {t("auth.login")}
          </Link>
        </p>
      </div>
    </div>
  );
}
