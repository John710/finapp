"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useState } from "react";
import { normalizeLocale } from "@/i18n/client";
import { localizedPath } from "@/i18n/paths";
import { normalizeAccountEmail } from "@/lib/account-login";
import { authClient } from "@/lib/auth-client";

export function AccountMailForm({ mode }: { mode: "change" | "recover" }) {
  const t = useTranslations("suiteAuth");
  const locale = normalizeLocale(useLocale());
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth/account-mail", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const { enabled } = (await response.json()) as { enabled: boolean };
        if (!controller.signal.aborted) setAvailable(enabled === true);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  if (!available) return null;
  const change = mode === "change";
  const label = t(change ? "changeAccountEmail" : "recoverAccount");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    const email = normalizeAccountEmail(
      String(new FormData(event.currentTarget).get("email") ?? ""),
    );
    if (!email) {
      setState("failed");
      return;
    }
    const callback = new URL(
      localizedPath(locale, change ? "/profile" : "/reset-password"),
      window.location.origin,
    ).href;
    setState("sending");
    void (async () => {
      try {
        const response = change
          ? await authClient.changeEmail({ newEmail: email, callbackURL: callback })
          : await authClient.requestPasswordReset({ email, redirectTo: callback });
        setState(response.error ? "failed" : "sent");
      } catch {
        setState("failed");
      }
    })();
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <form className="flex w-full flex-col gap-2" onSubmit={submit}>
          <label className="flex flex-col gap-1 text-sm">
            {t(change ? "newAccountEmail" : "email")}
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={191}
              className="input w-full"
            />
          </label>
          <button
            type="submit"
            className="btn btn-outline btn-sm self-start"
            disabled={state === "sending"}
          >
            {t("sendAccountLink")}
          </button>
          {state === "sent" && (
            <p role="status" className="text-sm">
              {t(change ? "accountEmailLinkSent" : "accountResetLinkSent")}
            </p>
          )}
          {state === "failed" && (
            <p role="alert" className="text-error text-sm">
              {t("error")}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
