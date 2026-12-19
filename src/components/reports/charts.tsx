"use client";

/**
 * FinApp web — the drawings of the reports screen.
 *
 * The Vue app rendered its charts with ECharts; these two are plain markup instead, so they weigh
 * nothing, follow the theme colours (success for money in, error for money out, the category's own
 * colour for a breakdown) and read correctly in both themes without a chart library.
 *
 * A bar keeps its proportions with a percentage height inside a fixed-height track, and every bar
 * is wrapped in the shared `Tooltip`, which is what carries the exact figures.
 */

import { Tooltip } from "@/components/tooltip";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/format";
import type { Locale } from "@/i18n/client";

/** One month of the trend, as `GET /reports/trend` answers it. */
export interface TrendPoint {
  month: string;
  income: number;
  expense: number;
}

/** One row of a breakdown: a slice of the total with its share of it. */
export interface BreakdownRow {
  key: string;
  label: string;
  /** The category's colour, or null when it has none. */
  color: string | null;
  value: number;
  share: number;
}

/** A month key ("2026-12") written out in the reader's language. */
export function monthLabel(month: string, locale: Locale): string {
  const [year, index] = month.split("-").map(Number);
  if (!year || !index) return month;
  return new Intl.DateTimeFormat(locale, { month: "short", year: "2-digit" }).format(
    new Date(year, index - 1, 1),
  );
}

/** Income and expense per month, two bars a month, scaled to the tallest of them. */
export function TrendChart({
  points,
  locale,
  currency,
}: {
  points: TrendPoint[];
  locale: Locale;
  currency: string;
}) {
  const peak = Math.max(1, ...points.map((point) => Math.max(point.income, point.expense)));
  const height = (value: number) => `${Math.round((value / peak) * 100)}%`;

  return (
    <div className="overflow-x-auto">
      <div className="flex flex-col gap-2">
        <div className="flex h-56 items-end gap-2">
          {points.map((point) => (
            <Tooltip
              key={point.month}
              className="flex h-full min-w-10 flex-1 flex-col justify-end"
              label={`${monthLabel(point.month, locale)}: +${formatMoney(
                point.income,
                currency,
                locale,
              )} / −${formatMoney(point.expense, currency, locale)}`}
            >
              <span className="flex h-full w-full items-end justify-center gap-0.5">
                <span
                  className="w-1/2 rounded-t bg-success"
                  style={{ height: height(point.income) }}
                />
                <span
                  className="w-1/2 rounded-t bg-error"
                  style={{ height: height(point.expense) }}
                />
              </span>
            </Tooltip>
          ))}
        </div>
        <div className="flex gap-2">
          {points.map((point) => (
            <span
              key={point.month}
              className="min-w-10 flex-1 truncate text-center text-base-content/60 text-xs"
            >
              {monthLabel(point.month, locale)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A breakdown as a list of bars: the label and the amount above, the share as the bar itself. */
export function BreakdownBars({
  rows,
  locale,
  currency,
}: {
  rows: BreakdownRow[];
  locale: Locale;
  currency: string;
}) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn("size-2.5 shrink-0 rounded-full", !row.color && "bg-base-300")}
                style={{ backgroundColor: row.color ?? undefined }}
              />
              <span className="truncate">{row.label}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(row.value, currency, locale)}
              <span className="ms-2 text-base-content/50 text-xs">{row.share}%</span>
            </span>
          </span>
          <span className="h-2 w-full overflow-hidden rounded-full bg-base-200">
            <span
              className="block h-full rounded-full"
              style={{
                width: `${Math.max(row.share, 1)}%`,
                backgroundColor: row.color ?? "#94a3b8",
              }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
