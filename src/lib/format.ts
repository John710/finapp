"use client";

/**
 * FinApp web — money, number and date formatting.
 *
 * A Postgres numeric arrives as a string, so every helper starts with Number(). A currency the
 * browser does not know (some crypto symbols are not ISO 4217) falls back to a plain number and the
 * code, so the page still renders instead of throwing.
 */

import type { Locale } from "@/i18n/client";

function toNumber(value: number | string | null | undefined): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

/** `1 234,56 ₽` — an amount of `currency` in the current language. */
export function formatMoney(
  value: number | string | null | undefined,
  currency: string,
  locale: Locale,
  /** A crypto account keeps enough digits to show a fraction of a coin. */
  crypto = false,
): string {
  const amount = toNumber(value);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: crypto ? 8 : 2,
    }).format(amount);
  } catch {
    // Not an ISO 4217 code (a crypto symbol): show the plain number and the code.
    return `${formatNumber(amount, locale)} ${currency}`;
  }
}

/** `0,00000001` — a plain number with up to eight decimals (a crypto balance). */
export function formatNumber(value: number | string | null | undefined, locale: Locale): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 8,
  }).format(toNumber(value));
}

/** `2026-12-10T00:00:00.000Z` → `2026-12-10`. */
export function dayOf(value: string | Date): string {
  return String(value).slice(0, 10);
}

/** `2026-12-10` → `10.12.2026`, built in local time so the day never shifts. */
export function formatDate(value: string, locale: Locale): string {
  const [year, month, day] = dayOf(value).split("-").map(Number);
  if (!year || !month || !day) return dayOf(value);
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(year, month - 1, day));
}

/** `2026-12-10` → `10 дек. 2026 г.` — the short month a list of days reads well in. */
export function formatDay(value: string, locale: Locale): string {
  const [year, month, day] = dayOf(value).split("-").map(Number);
  if (!year || !month || !day) return dayOf(value);
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(year, month - 1, day));
}
