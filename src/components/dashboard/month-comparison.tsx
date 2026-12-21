"use client";

import { useState } from "react";
import { DashboardLineChart, plotHeight, plotWidth } from "@/components/dashboard/line-chart";
import { monthLabel } from "@/components/reports/charts";
import { useI18n } from "@/i18n/client";
import { formatDate, formatMoney } from "@/lib/format";

interface ComparisonDay {
  day: number;
  current: number | null;
  median: number | null;
  lower: number | null;
  upper: number | null;
}

export interface MonthComparisonData {
  base_currency: string;
  month: string;
  as_of: string;
  months_used: number;
  incomplete_currency: boolean;
  days: ComparisonDay[];
}

export function MonthComparison({ data }: { data: MonthComparisonData }) {
  const { t, locale } = useI18n();
  const [selected, setSelected] = useState<number>();
  const { days, month } = data;
  const hasHistory = days.some(({ median }) => median !== null);
  const defaultDay = Number(data.as_of.slice(-2));
  const activeIndex = days.findIndex(({ day }) => day === (selected ?? defaultDay));
  const active = days[activeIndex];
  if (!active) return <p className="text-sm">{t("dashboard.no_chart_data")}</p>;

  const values = days
    .flatMap(({ current, median, lower, upper }) => [current, median, lower, upper])
    .filter((value): value is number => value !== null);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const y = (value: number) =>
    plotHeight - 8 - ((value - low) / (high - low || 1)) * (plotHeight - 20);
  const x = (index: number) => (index / Math.max(1, days.length - 1)) * plotWidth;
  const project = (key: "current" | "median") =>
    days.map((entry, index) => {
      const value = entry[key];
      return value === null ? null : { x: x(index), y: y(value) };
    });
  const bands: string[] = [];
  let top: string[] = [];
  let bottom: string[] = [];
  const closeBand = () => {
    if (top.length > 1) bands.push([...top, ...bottom.reverse()].join(" "));
    top = [];
    bottom = [];
  };
  for (const [index, { lower, upper }] of days.entries()) {
    if (lower === null || upper === null) {
      closeBand();
    } else {
      top.push(`${x(index)},${y(upper)}`);
      bottom.push(`${x(index)},${y(lower)}`);
    }
  }
  closeBand();

  const money = (value: number | null) =>
    value === null ? "—" : formatMoney(value, data.base_currency, locale);
  const date = (day: number) => formatDate(`${month}-${String(day).padStart(2, "0")}`, locale);
  const currentLabel = monthLabel(month, locale);
  const medianLabel = t("dashboard.comparison_median");
  const bandLabel = t("dashboard.comparison_band");
  const bandValue = ({ lower, upper }: ComparisonDay) =>
    lower === null || upper === null ? "—" : `${money(lower)} – ${money(upper)}`;
  const ticks = [...new Set([1, 7, 14, 21, days.length])];

  return (
    <div className="mt-4">
      <div className="flex flex-wrap justify-between gap-2 text-base-content/70 text-xs">
        <p>{t("dashboard.comparison_change")}</p>
        <span className="tabular-nums">{date(active.day)}</span>
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <div className="flex gap-1.5">
          <dt className="flex items-center gap-1.5 text-base-content/75">
            <span className="size-2 rounded-full bg-primary" aria-hidden />
            {currentLabel}
          </dt>
          <dd className="font-medium tabular-nums">{money(active.current)}</dd>
        </div>
        {hasHistory && (
          <>
            <div className="flex gap-1.5">
              <dt className="flex items-center gap-1.5 text-base-content/75">
                <span className="size-2 rounded-full bg-info" aria-hidden />
                {medianLabel}
              </dt>
              <dd className="font-medium tabular-nums">{money(active.median)}</dd>
            </div>
            <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
              <dt className="flex items-center gap-1.5 text-base-content/75">
                <span className="size-2 rounded-sm bg-info/30" aria-hidden />
                {bandLabel}
              </dt>
              <dd className="font-medium tabular-nums">{bandValue(active)}</dd>
            </div>
          </>
        )}
      </dl>
      <DashboardLineChart
        className="mt-3 h-28 sm:h-32"
        areaBaseline={y(0)}
        showBaseline
        bands={bands}
        keyboardNavigation
        series={[
          { key: "median", points: project("median"), stroke: "stroke-info", dot: "bg-info" },
          {
            key: "current",
            points: project("current"),
            stroke: "stroke-primary",
            dot: "bg-primary",
          },
        ]}
        labels={days.map(
          (entry) =>
            `${date(entry.day)}, ${currentLabel} ${money(entry.current)}, ${medianLabel} ${money(entry.median)}, ${bandLabel} ${bandValue(entry)}`,
        )}
        activeIndex={activeIndex}
        onSelect={(index) => setSelected(days[index]?.day)}
      />
      <div aria-hidden className="relative mt-1 h-4 text-base-content/65 text-xs">
        {ticks.map((day) => (
          <span
            key={day}
            className="absolute -translate-x-1/2"
            style={{ left: `${Math.min(98, Math.max(2, (x(day - 1) / plotWidth) * 100))}%` }}
          >
            {day}
          </span>
        ))}
      </div>
      <p className="mt-2 text-base-content/65 text-xs">
        {hasHistory
          ? t("dashboard.comparison_samples", { count: data.months_used })
          : t("dashboard.comparison_no_history")}
      </p>
      {data.incomplete_currency && (
        <p className="mt-1 text-base-content/70 text-xs">
          {t("dashboard.comparison_missing_rates")}
        </p>
      )}
    </div>
  );
}
