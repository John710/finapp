"use client";

/**
 * FinApp web — the client of the Fastify API.
 *
 * The session lives in httpOnly cookies the backend sets (the access token and the refresh token),
 * so nothing is kept in JavaScript: every request is sent with `credentials: "include"`. On a 401
 * the session is refreshed once and the request retried; if the refresh fails the person is sent to
 * the sign-in page, remembering where they were.
 *
 * In the image Fastify serves the API and these files from one origin, so the base is relative. A
 * development server (`next dev`) points at the backend through NEXT_PUBLIC_API_URL.
 */

import { type Locale, normalizeLocale, translate } from "@/lib/i18n";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";

/** The API base, for the few calls that do not go through `api()` (the public setup check). */
export const API_BASE = API_URL;

/** A failed request, with the status and any extra fields the API sent (for example totp_required). */
export class ApiError extends Error {
  status: number;
  [key: string]: unknown;

  constructor(message: string, status: number, extra: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    for (const [key, value] of Object.entries(extra)) {
      if (key !== "error") this[key] = value;
    }
  }
}

/** A refresh that already failed: the queued requests must not each retry and hammer the limiter. */
let refreshDead = false;
let refreshPromise: Promise<unknown> | null = null;

export function clearRefreshDead(): void {
  refreshDead = false;
}

function currentLocale(): Locale {
  const stored = typeof window === "undefined" ? null : window.localStorage.getItem("lang");
  return normalizeLocale(stored);
}

function redirectToLogin(): void {
  const { pathname, search } = window.location;
  const onAuthPage = pathname === "/login" || pathname === "/register";
  const here = `${pathname}${search}`;
  window.location.href =
    onAuthPage || here === "/" ? "/login" : `/login?redirect=${encodeURIComponent(here)}`;
}

async function refreshSession(): Promise<unknown> {
  if (refreshDead) throw new Error(translate(currentLocale(), "errors.session_expired"));
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        refreshDead = true;
        throw new Error(translate(currentLocale(), "errors.session_expired"));
      }
      return res.json();
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export interface ApiOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** `blob` returns the raw body (a file download) instead of parsed JSON. */
  responseType?: "json" | "blob";
}

export async function api<T = unknown>(path: string, options: ApiOptions = {}): Promise<T> {
  const { responseType = "json", body, headers, ...rest } = options;
  const url = `${API_URL}${path}`;

  const init: RequestInit = {
    ...rest,
    credentials: "include",
    headers: {
      ...(body !== undefined && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...(headers as Record<string, string> | undefined),
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  };

  let res = await fetch(url, init);

  if (res.status === 401 && !path.startsWith("/auth/")) {
    try {
      await refreshSession();
    } catch {
      redirectToLogin();
      throw new Error(translate(currentLocale(), "errors.session_expired"));
    }
    res = await fetch(url, init);
    if (res.status === 401) {
      redirectToLogin();
      throw new Error(translate(currentLocale(), "errors.session_expired"));
    }
  }

  if (!res.ok) {
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const locale = currentLocale();
    // A framework rate-limit rejection arrives in English with a statusCode; the app's own 429
    // (the rates refresh throttle) sends its own localized message and is kept.
    const ownThrottle =
      res.status === 429 && payload.statusCode === undefined && typeof payload.error === "string";
    if (!ownThrottle && (res.status === 429 || payload.statusCode === 429)) {
      throw new ApiError(translate(locale, "errors.rate_limited"), res.status);
    }
    const message =
      typeof payload.message === "string" && payload.message
        ? payload.message
        : typeof payload.error === "string" && payload.error
          ? payload.error
          : translate(locale, "errors.http_status", { status: res.status });
    throw new ApiError(message, res.status, payload);
  }

  if (res.status === 204) return null as T;
  if (responseType === "blob") return (await res.blob()) as T;
  return (await res.json()) as T;
}
