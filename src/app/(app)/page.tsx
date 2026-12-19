"use client";

/**
 * FinApp web — the dashboard.
 *
 * One request (`/reports/dashboard`) brings the page: the month's income and expense, the total
 * balance, the accounts, the debts, the recurring commitments, the trend, the net worth and the
 * latest movements; the expense breakdown comes from `/reports/by-category` for the current month.
 * A fresh account sees a short invitation instead of a wall of zeroes.
 */

import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Coins,
  HandCoins,
  Percent,
  Plus,
  Scale,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { BreakdownBars, TrendChart } from "@/components/reports/charts";
import { SkeletonBlock, SkeletonCards, SkeletonHeader, SkeletonRows } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/i18n/client";

interface DashboardData {
  month_summary: { income: number; expense: number; net: number };
  total_balance: number;
  trend: Array<{ month: string; income: number; expense: number }>;
  net_worth: Array<{ month: string; balance: number }>;
  accounts: Array<{ id: number; name: string; type: string; balance: number; currency: string }>;
  recent_transactions: Array<{
    id: number;
    date: string;
    amount: number;
    type: string;
    account_name?: string | null;
    category_name?: string | null;
    category_color?: string | null;
  }>;
  recurring: {
    monthly_commitments: number;
    active_count: number;
    upcoming: Array<{ id: string; name?: string; date: string; amount: number; type?: string }>;
  };
  debts_summary: { owed: number; lent: number; count: number };
  base_currency: string;
}

/** One row of `GET /currencies`: the newest rate from one currency into another. */
interface RateRow {
  from_currency: string;
  to_currency: string;
  rate: string | number;
}

interface CategoryRow {
  category_id: number | null;
  category_name: string | null;
  category_color: string | null;
  type: string;
  total: number;
  percentage: number;
}

/** The net worth as a quiet line: the shape matters, the numbers are on the axis. */
function NetWorthLine({ points }: { points: Array<{ month: string; balance: number }> }) {
  const width = 100;
  const height = 30;
  const values = points.map((point) => point.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const lo = max === min ? min - (Math.abs(min) || 1) : min;
  const hi = max === min ? max + (Math.abs(max) || 1) : max;
  const path = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * width;
      const y = height - ((value - lo) / (hi - lo)) * height;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-20 w-full"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={`${path} L${width},${height} L0,${height} Z`}
        className="fill-primary/10"
        stroke="none"
      />
      <path
        d={path}
        className="stroke-primary"
        fill="none"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Card({
  label,
  value,
  sub,
  icon,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: ReactNode;
  tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-box border border-base-300 bg-base-100 p-4">
      <span className="flex items-center gap-1.5 text-base-content/60 text-xs uppercase tracking-wide">
        {icon}
        {label}
      </span>
      <span className={`truncate font-semibold text-xl tabular-nums ${tone ?? ""}`}>{value}</span>
      {sub && <span className="truncate text-base-content/50 text-xs">{sub}</span>}
    </div>
  );
}

function DashboardView() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [cryptoTotal, setCryptoTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const base = user?.base_currency ?? "USD";

  const load = useCallback(async () => {
    try {
      const answer = await api<DashboardData>(
        `/reports/dashboard?base_currency=${encodeURIComponent(base)}`,
      );
      setData(answer);
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }, [base, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // The breakdown covers the current month, which is what the card is about.
  useEffect(() => {
    const now = new Date();
    const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    const to = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    void (async () => {
      try {
        const rows = await api<CategoryRow[]>(
          `/reports/by-category?from=${from}&to=${to}&base_currency=${encodeURIComponent(base)}`,
        );
        setCategories(Array.isArray(rows) ? rows : []);
      } catch {
        setCategories([]);
      }
    })();
  }, [base]);

  // The crypto card is the only figure the dashboard endpoint does not convert, so the coins are
  // added up here through the stored rates; a coin without a rate keeps its own nominal value.
  useEffect(() => {
    if (!data) return;
    const coins = data.accounts.filter((account) => account.type === "crypto");
    if (coins.length === 0) {
      setCryptoTotal(0);
      return;
    }
    void (async () => {
      try {
        const rates = await api<RateRow[]>("/currencies");
        const rateOf = (from: string) =>
          from === base
            ? 1
            : Number(
                rates.find((row) => row.from_currency === from && row.to_currency === base)?.rate,
              );
        setCryptoTotal(
          coins.reduce((sum, coin) => {
            const rate = rateOf(coin.currency);
            return sum + Number(coin.balance) * (Number.isFinite(rate) && rate > 0 ? rate : 1);
          }, 0),
        );
      } catch {
        setCryptoTotal(0);
      }
    })();
  }, [data, base]);

  const money = useCallback(
    (value: number | undefined) => formatMoney(value ?? 0, base, locale),
    [base, locale],
  );

  // How much of this month's income was not spent, clamped to 0–100 so a month with a windfall
  // does not draw a bar longer than the card.
  const savingsRate =
    data && data.month_summary.income > 0
      ? Math.max(
          0,
          Math.min(
            100,
            ((data.month_summary.income - data.month_summary.expense) / data.month_summary.income) *
              100,
          ),
        )
      : 0;

  const expenseRows = useMemo(
    () =>
      categories
        .filter((row) => row.type === "expense" && Number(row.total) > 0)
        .slice(0, 8)
        .map((row) => ({
          key: String(row.category_id ?? row.category_name ?? "none"),
          label: row.category_name ?? t("transactions.no_category"),
          color: row.category_color,
          value: Number(row.total),
          share: row.percentage,
        })),
    [categories, t],
  );

  if (error) {
    return <p className="text-error text-sm">{error}</p>;
  }

  if (!data) {
    // The placeholders sit where the real cards will: the page does not jump when they arrive.
    return (
      <div className="flex flex-col gap-6">
        <SkeletonHeader />
        <SkeletonCards count={6} />
        <SkeletonBlock className="h-56" />
        <SkeletonRows rows={5} />
      </div>
    );
  }

  // A fresh instance has nothing to chart yet.
  if (data.accounts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-box border border-base-300 bg-base-100 p-12 text-center">
        <h1 className="font-semibold font-serif text-lg">{t("dashboard.no_data")}</h1>
        <p className="text-base-content/60 text-sm">{t("dashboard.no_data_desc")}</p>
        <Link href="/transactions?new=1" className="btn btn-primary">
          <Plus className="size-4" />
          {t("dashboard.add_transaction")}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-semibold font-serif text-2xl">{t("nav.dashboard")}</h1>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          label={t("dashboard.total_balance")}
          value={money(data.total_balance)}
          icon={<Scale className="size-3.5" />}
        />
        <Card
          label={t("dashboard.income_month")}
          value={money(data.month_summary.income)}
          icon={<ArrowUpRight className="size-3.5" />}
          tone="text-success"
        />
        <Card
          label={t("dashboard.expense_month")}
          value={money(data.month_summary.expense)}
          icon={<ArrowDownRight className="size-3.5" />}
          tone="text-error"
        />
        <Card
          label={t("dashboard.active_accounts")}
          value={String(data.accounts.length)}
          icon={<Wallet className="size-3.5" />}
        />
        <Card
          label={t("dashboard.unpaid_debts")}
          value={money(data.debts_summary.owed)}
          sub={t("reports.unpaid")}
          icon={<HandCoins className="size-3.5" />}
          tone="text-error"
        />
        <Card
          label={t("dashboard.crypto_balance")}
          value={money(cryptoTotal)}
          sub={String(data.accounts.filter((account) => account.type === "crypto").length)}
          icon={<Coins className="size-3.5" />}
        />
        <Card
          label={t("dashboard.savings_rate")}
          value={`${Math.round(savingsRate)} %`}
          sub={t("dashboard.savings_rate_desc")}
          icon={<Percent className="size-3.5" />}
        />
        <Card
          label={t("dashboard.monthly_commitments")}
          value={money(data.recurring.monthly_commitments)}
          sub={t("dashboard.active_subscriptions", { count: data.recurring.active_count })}
          icon={<CalendarClock className="size-3.5" />}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("dashboard.income_vs_expense")}</h2>
        {data.trend.length > 0 ? (
          <TrendChart points={data.trend} locale={locale} currency={base} />
        ) : (
          <p className="text-base-content/60 text-sm">{t("dashboard.no_chart_data")}</p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold font-serif text-lg">
            {t("dashboard.expenses_by_category")}
          </h2>
          {expenseRows.length > 0 ? (
            <BreakdownBars rows={expenseRows} locale={locale} currency={base} />
          ) : (
            <p className="text-base-content/60 text-sm">{t("dashboard.no_chart_data")}</p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-semibold font-serif text-lg">{t("dashboard.net_worth")}</h2>
          {data.net_worth.length > 1 ? (
            <NetWorthLine points={data.net_worth} />
          ) : (
            <p className="text-base-content/60 text-sm">{t("dashboard.no_chart_data")}</p>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("dashboard.upcoming_occurrences")}</h2>
        {data.recurring.upcoming.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("recurring.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
            {data.recurring.upcoming.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm">{item.name ?? ""}</span>
                <span className="shrink-0 text-base-content/60 text-xs">
                  {formatDate(item.date, locale)}
                </span>
                <span className="shrink-0 text-sm tabular-nums">{money(item.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("transactions.title")}</h2>
        {data.recent_transactions.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
            {data.recent_transactions.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  className="inline-block size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: item.category_color ?? "currentColor" }}
                  aria-hidden
                />
                <Tooltip label={item.account_name ?? ""} className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {item.category_name ?? t("transactions.no_category")}
                  </span>
                </Tooltip>
                <span className="shrink-0 text-base-content/60 text-xs">
                  {formatDate(item.date, locale)}
                </span>
                <span
                  className={`shrink-0 text-sm tabular-nums ${item.type === "income" ? "text-success" : ""}`}
                >
                  {money(item.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return <DashboardView />;
}
