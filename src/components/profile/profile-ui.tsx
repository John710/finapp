"use client";
import { useTranslations } from "next-intl";
/** Shared profile transport and operation lifecycle for normalized cookie-only endpoints. */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
export async function profileRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", ...init });
  const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
  if (!response.ok) throw new Error(typeof body?.message === "string" ? body.message : "");
  return body as T;
}
export function profileMutation<T>(path: string, method: string, body?: unknown): Promise<T> {
  return profileRequest<T>(path, {
    method,
    headers:
      body === undefined || body instanceof FormData
        ? undefined
        : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
}
export function useProfileTask() {
  const t = useTranslations("suiteProfile");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(
    async (action: () => Promise<void>, success?: string) => {
      if (busy.current) return;
      busy.current = true;
      setPending(true);
      setError(null);
      setMessage(null);
      try {
        await action();
        if (alive.current && success) setMessage(success);
      } catch (value) {
        if (alive.current)
          setError(value instanceof Error && value.message ? value.message : t("error"));
      } finally {
        busy.current = false;
        if (alive.current) setPending(false);
      }
    },
    [t],
  );
  return { pending, error, message, run, setError };
}
export function ProfileFeedback({
  error,
  message,
}: {
  error: string | null;
  message: string | null;
}) {
  return (
    <>
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-success text-sm">
          {message}
        </p>
      )}
    </>
  );
}
export function ProfileSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="card card-border min-w-0 bg-base-100">
      <div className="card-body gap-4">
        <div>
          <h2 className="font-semibold font-serif text-lg">{title}</h2>
          {hint && <p className="mt-1 text-base-content/60 text-sm">{hint}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}
export function profileDate(value: string, locale: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
export function profileUpdated(identity: unknown) {
  window.dispatchEvent(new CustomEvent("suite:profile-updated", { detail: identity }));
}
