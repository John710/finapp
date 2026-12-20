"use client";

/**
 * FinApp web — the reports.
 *
 * Three requests answer the page: `GET /reports/summary` for the four figures, `GET /reports/by-category`
 * for the breakdown (one request carries both types; the toggle is a filter in the browser) and
 * `GET /reports/trend` for the monthly series. The breakdown by account has no endpoint of its own,
 * so it is built from one summary request per account (`account_id` narrows the same aggregation).
 *
 * The period lives in the address bar, so a report can be reloaded or shared; a named period
 * (today / this week / this month) fills the two dates in, and anything typed afterwards is custom.
 * The CSV export is the ledger of the same window, straight from `GET /export/csv`.
 */

import { Download } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import {
  BreakdownBars,
  type BreakdownRow,
  TrendChart,
  type TrendPoint,
} from "@/components/reports/charts";
import { SkeletonBlock, SkeletonCards, SkeletonRows } from "@/components/skeleton";
import { useI18n } from "@/i18n/client";
import type { Account } from "@/lib/accounts";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

type Period = "today" | "week" | "month" | "custom";

const PERIODS: Period[] = ["today", "week", "month", "custom"];

const PERIOD_KEY: Record<Period, string> = {
  today: "reports.today",
  week: "reports.this_week",
  month: "reports.this_month",
  custom: "reports.custom",
};

interface Range {
  from: string;
  to: string;
}

interface Summary {
  total_income: number;
  total_expense: number;
  total_transfer: number;
  net: number;
  count: number;
}

interface CategoryTotal {
  id: number | null;
  name: string | null;
  color: string | null;
  total: number;
  count: number;
  type: string;
  percentage: number;
}

interface AccountTotals {
  id: number;
  name: string;
  income: number;
  expense: number;
  net: number;
}

/** Today as the API and the date inputs want it: the local day, not UTC. */
function todayValue(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** The days a named period covers; the custom one is whatever the inputs hold. */
function periodRange(period: Period): Range | null {
  const today = todayValue();
  if (period === "today") return { from: today, to: today };
  if (period === "week") {
    const start = new Date(`${today}T00:00:00`);
    start.setDate(start.getDate() - start.getDay());
    return { from: start.toLocaleDateString("sv-SE"), to: today };
  }
  if (period === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  return null;
}

/** The window a link carried in, or null when it carried none. */
function windowFromUrl(params: { get: (key: string) => string | null }): Range | null {
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  return from || to ? { from, to } : null;
}

function ReportsScreen() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();

  const base = user?.base_currency ?? "USD";

  const [filters, setFilters] = useState<Range>({ from: "", to: "" });
  const [applied, setApplied] = useState<Range | null>(null);
  const [period, setPeriod] = useState<Period>("month");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [categories, setCategories] = useState<CategoryTotal[]>([]);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [accountTotals, setAccountTotals] = useState<AccountTotals[]>([]);
  const [categoryType, setCategoryType] = useState<"expense" | "income">("expense");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The window is decided once, on the client: a link may carry one, otherwise it is this month.
  // Doing it here (rather than while rendering) keeps the exported HTML free of the build day.
  // biome-ignore lint/correctness/useExhaustiveDependencies: decided once, on the client
  useEffect(() => {
    const carried = windowFromUrl(params);
    const range = carried ?? periodRange("month") ?? { from: "", to: "" };
    setFilters(range);
    setApplied(range);
    setPeriod(carried ? "custom" : "month");
  }, []);

  useEffect(() => {
    if (!applied) return;
    const controller = new AbortController();
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const query = new URLSearchParams({ base_currency: base });
        if (applied.from) query.set("from", applied.from);
        if (applied.to) query.set("to", applied.to);

        const [totals, byCategory, monthly, accounts] = await Promise.all([
          api<Summary>(`/reports/summary?${query}`, { signal: controller.signal }),
          api<CategoryTotal[]>(`/reports/by-category?${query}`, { signal: controller.signal }),
          api<TrendPoint[]>(`/reports/trend?${query}`, { signal: controller.signal }),
          api<Account[]>("/accounts", { signal: controller.signal }),
        ]);

        // The same aggregation, narrowed to one account at a time.
        const perAccount = await Promise.all(
          accounts.map(async (account) => {
            const own = new URLSearchParams(query);
            own.set("account_id", String(account.id));
            const answer = await api<Summary>(`/reports/summary?${own}`, {
              signal: controller.signal,
            });
            return {
              id: account.id,
              name: account.name,
              income: answer.total_income,
              expense: answer.total_expense,
              net: answer.net,
            };
          }),
        );

        if (!active) return;
        setSummary(totals);
        setCategories(byCategory);
        setTrend(monthly);
        setAccountTotals(
          perAccount
            .filter((row) => row.income !== 0 || row.expense !== 0)
            .sort((a, b) => b.expense - a.expense),
        );
        setError(null);
      } catch (err) {
        // A cancelled request is the next window already loading, not a failure to report.
        if (!active || (err as Error)?.name === "AbortError") return;
        setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [applied, base, t]);

  // The window is kept in the address bar so a report can be reloaded or shared.
  useEffect(() => {
    if (!applied) return;
    const query = new URLSearchParams();
    if (applied.from) query.set("from", applied.from);
    if (applied.to) query.set("to", applied.to);
    const search = query.toString();
    router.replace(search ? `/reports?${search}` : "/reports", { scroll: false });
  }, [applied, router]);

  const choosePeriod = useCallback((next: Period) => {
    setPeriod(next);
    const range = periodRange(next);
    if (!range) return;
    setFilters(range);
    setApplied(range);
  }, []);

  const exportCsv = useCallback(async () => {
    if (exporting || !applied) return;
    setExporting(true);
    try {
      const query = new URLSearchParams();
      if (applied.from) query.set("from", applied.from);
      if (applied.to) query.set("to", applied.to);
      const blob = await api<Blob>(`/export/csv?${query}`, { responseType: "blob" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `finapp_export_${todayValue()}.csv`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setExporting(false);
    }
  }, [applied, exporting, toast, t]);

  const money = useCallback(
    (value: number | undefined) => formatMoney(value ?? 0, base, locale),
    [base, locale],
  );

  const typedCategories = categories.filter((row) => row.type === categoryType);
  const breakdown: BreakdownRow[] = typedCategories.map((row) => ({
    key: `${row.type}-${row.id ?? "none"}`,
    label: row.name ?? t("categories.uncategorized"),
    color: row.color,
    value: Number(row.total),
    share: Math.round(Number(row.percentage)),
  }));

  const cards = summary
    ? [
        {
          key: "income",
          label: t("reports.total_income"),
          value: `+${money(summary.total_income)}`,
          tone: "text-success",
        },
        {
          key: "expense",
          label: t("reports.total_expense"),
          value: `−${money(summary.total_expense)}`,
          tone: "text-error",
        },
        {
          key: "transfer",
          label: t("reports.total_transfer"),
          value: money(summary.total_transfer),
          tone: "",
        },
        {
          key: "net",
          label: t("reports.net"),
          value: money(summary.net),
          tone: summary.net >= 0 ? "text-success" : "text-error",
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("reports.title")}</h1>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={exporting}
          onClick={() => void exportCsv()}
        >
          <Download className="size-4" />
          {t("reports.export_csv")}
        </button>
      </div>

      <section className="flex flex-wrap items-end gap-3 rounded-box border border-base-300 bg-base-100 p-3">
        <div className="flex gap-1 rounded-field bg-base-200 p-1">
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => choosePeriod(value)}
              className={cn(
                "rounded-selector px-3 py-1.5 text-sm transition-colors",
                period === value ? "bg-base-100 font-medium shadow-sm" : "text-base-content/60",
              )}
            >
              {t(PERIOD_KEY[value])}
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("reports.from")}</span>
          <input
            className="input"
            type="date"
            value={filters.from}
            onChange={(event) => {
              setPeriod("custom");
              setFilters({ ...filters, from: event.target.value });
            }}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("reports.to")}</span>
          <input
            className="input"
            type="date"
            value={filters.to}
            onChange={(event) => {
              setPeriod("custom");
              setFilters({ ...filters, to: event.target.value });
            }}
          />
        </label>

        <button
          type="button"
          className="btn btn-primary"
          disabled={loading}
          onClick={() => setApplied(filters)}
        >
          {loading ? t("common.loading") : t("reports.apply")}
        </button>
      </section>

      {error && <p className="text-error text-sm">{error}</p>}

      {!summary && loading ? (
        <div className="flex flex-col gap-6">
          <SkeletonCards count={4} columns={2} />
          <SkeletonBlock className="h-56" />
          <SkeletonRows rows={5} />
        </div>
      ) : (
        <div className={cn("flex flex-col gap-6 transition-opacity", loading && "opacity-60")}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((card) => (
              <div
                key={card.key}
                className="flex flex-col gap-1 rounded-box border border-base-300 bg-base-100 p-4"
              >
                <span className="text-base-content/60 text-xs uppercase tracking-wide">
                  {card.label}
                </span>
                <span className={cn("font-semibold text-xl tabular-nums", card.tone)}>
                  {card.value}
                </span>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold font-serif text-lg">{t("reports.monthly_trend")}</h2>
                <span className="flex gap-3 text-base-content/60 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-success" />
                    {t("reports.income")}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-error" />
                    {t("reports.expense")}
                  </span>
                </span>
              </div>
              {trend.length === 0 ? (
                <p className="py-10 text-center text-base-content/60 text-sm">
                  {t("dashboard.no_chart_data")}
                </p>
              ) : (
                <TrendChart points={trend} locale={locale} currency={base} />
              )}
            </section>

            <section className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold font-serif text-lg">
                  {categoryType === "income"
                    ? t("reports.income_by_category")
                    : t("reports.expenses_by_category")}
                </h2>
                <div className="flex gap-1 rounded-field bg-base-200 p-1">
                  {(["expense", "income"] as Array<"expense" | "income">).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={categoryType === value}
                      onClick={() => setCategoryType(value)}
                      className={cn(
                        "rounded-selector px-2.5 py-1 text-xs transition-colors",
                        categoryType === value
                          ? "bg-base-100 font-medium shadow-sm"
                          : "text-base-content/60",
                      )}
                    >
                      {t(`categories.types.${value}`)}
                    </button>
                  ))}
                </div>
              </div>
              {breakdown.length === 0 ? (
                <p className="py-10 text-center text-base-content/60 text-sm">
                  {t("dashboard.no_chart_data")}
                </p>
              ) : (
                <BreakdownBars rows={breakdown} locale={locale} currency={base} />
              )}
            </section>
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="font-semibold font-serif text-lg">{t("accounts.title")}</h2>
            {accountTotals.length === 0 ? (
              <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
            ) : (
              <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
                <table className="w-full text-sm">
                  <thead className="text-base-content/50 text-xs uppercase tracking-wide">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">{t("common.name")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("reports.income")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("reports.expense")}</th>
                      <th className="px-4 py-2 text-right font-medium">{t("reports.net")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-300">
                    {accountTotals.map((row) => (
                      <tr key={row.id}>
                        <td className="truncate px-4 py-2">{row.name}</td>
                        <td className="px-4 py-2 text-right text-success tabular-nums">
                          {money(row.income)}
                        </td>
                        <td className="px-4 py-2 text-right text-error tabular-nums">
                          {money(row.expense)}
                        </td>
                        <td
                          className={cn(
                            "px-4 py-2 text-right tabular-nums",
                            row.net >= 0 ? "text-success" : "text-error",
                          )}
                        >
                          {money(row.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  // The window is read from the address bar, which needs a boundary in a static export.
  return (
    <Suspense fallback={null}>
      <ReportsScreen />
    </Suspense>
  );
}
