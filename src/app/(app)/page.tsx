"use client";

import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  ChartNoAxesCombined,
  CircleDollarSign,
  type LucideIcon,
  Plus,
  Target,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { DashboardLineChart, plotHeight, plotWidth } from "@/components/dashboard/line-chart";
import { MonthComparison, type MonthComparisonData } from "@/components/dashboard/month-comparison";
import { useAuth } from "@/components/providers/auth-provider";
import { BreakdownBars, monthLabel } from "@/components/reports/charts";
import { SkeletonBlock, SkeletonHeader, SkeletonRows } from "@/components/skeleton";
import { type Locale, useI18n } from "@/i18n/client";
import { api } from "@/lib/api";
import { projectChartSeries } from "@/lib/chart-path";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import type { ProjectedOccurrence } from "@/lib/server/recurring-schedule";
import { cn } from "@/lib/utils";

type Money = number | string;

interface Account {
  id: number;
  name: string;
  type: string;
  balance: Money;
  currency: string;
  is_archived?: boolean;
}

interface Activity {
  date: string;
  amount?: Money;
  type?: string;
}

interface DashboardData {
  month_summary: { income: number; expense: number; net: number };
  total_balance: number;
  trend: Array<{ month: string; income: number; expense: number }>;
  net_worth: Array<{ month: string; balance: number }>;
  accounts: Account[];
  recent_transactions: Array<
    Activity & {
      id: number;
      note?: string | null;
      account_name?: string | null;
      account_currency?: string | null;
      category_name?: string | null;
    }
  >;
  recurring: {
    monthly_commitments: number;
    active_count: number;
    window: { from: string; to: string };
    upcoming: ProjectedOccurrence[];
  };
  debts_summary: { owed: number; lent: number; count: number };
  base_currency: string;
}

interface CategoryRow {
  id: number | null;
  name: string | null;
  color: string;
  type: string;
  total: number;
  percentage: number;
}

interface Budget {
  id: number;
  category_name?: string | null;
  tags: Array<{ name: string }>;
  progress: number;
  amount: Money;
  spent: Money;
  currency: string;
}

interface Goal {
  id: number;
  name: string;
  progress: number;
  target_amount: Money;
  current_amount: Money;
  currency: string;
  reached: boolean;
}

type Result<T> = { data: T } | { error: string };

function useDashboardRequest<T>(path: string) {
  const [request, setRequest] = useState<{ path: string; attempt: number; result: Result<T> }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const update = (result: Result<T>) => {
      if (!controller.signal.aborted) setRequest({ path, attempt, result });
    };
    void api<T>(path, { signal: controller.signal }).then(
      (data) => update({ data }),
      (error: unknown) => update({ error: error instanceof Error ? error.message : "" }),
    );
    return () => controller.abort();
  }, [path, attempt]);

  return {
    result: request?.path === path && request.attempt === attempt ? request.result : undefined,
    retry() {
      setAttempt((value) => value + 1);
    },
  };
}

function Panel({
  title,
  href,
  icon: Icon,
  children,
}: {
  title: string;
  href: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="min-w-0 rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 font-semibold font-serif text-lg">
          <Icon className="size-4 shrink-0 text-primary" aria-hidden />
          {title}
        </h2>
        <Link
          href={href}
          aria-label={t("dashboard.view_section", { section: title })}
          className="btn btn-ghost btn-sm gap-1 px-2 text-base-content/65"
        >
          {t("common.view_all")}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-field border border-base-300 border-dashed px-3 py-5 text-base-content/65 text-sm">
      {children}
    </p>
  );
}

function RequestError({ error, retry }: { error: string; retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-field bg-error/10 p-3">
      <p className="text-sm" role="alert">
        {error || t("errors.unexpected")}
      </p>
      <button type="button" className="btn btn-outline btn-sm" onClick={retry}>
        {t("dashboard.retry")}
      </button>
    </div>
  );
}

function BalanceComparison({ currency, range }: { currency: string; range: number }) {
  const { result, retry } = useDashboardRequest<MonthComparisonData>(
    `/reports/balance-comparison?base_currency=${encodeURIComponent(currency)}&months=${range}`,
  );
  if (!result) return <SkeletonBlock className="mt-4 h-40" />;
  if ("error" in result) return <RequestError error={result.error} retry={retry} />;
  return <MonthComparison key={result.data.month} data={result.data} />;
}

function Balance({ data }: { data: DashboardData }) {
  const { t, locale } = useI18n();
  const [range, setRange] = useState(6);
  const [comparisonRange, setComparisonRange] = useState(5);
  const [mode, setMode] = useState<"history" | "comparison">("history");
  const isComparison = mode === "comparison";
  const history = data.net_worth.slice(-range);
  const [selected, setSelected] = useState<string>();
  const selectedIndex = history.findIndex((point) => point.month === selected);
  const activeIndex = selectedIndex < 0 ? history.length - 1 : selectedIndex;
  const active = history[activeIndex];
  const { segments } = projectChartSeries(
    history.map((point) => point.balance),
    plotWidth,
    plotHeight - 24,
  );
  const points = (segments[0] ?? []).map(({ x, y }) => ({ x, y: y + 12 }));
  const money = (amount: Money) => formatMoney(amount, data.base_currency, locale);
  const selectableRanges = isComparison ? [3, 5, 12] : [3, 6, 12];
  const activeRange = isComparison ? comparisonRange : range;

  return (
    <section className="min-w-0 overflow-hidden rounded-box border border-primary/30 bg-linear-to-br from-primary/14 via-base-100 to-base-100 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base-content/75 text-sm">
            <Wallet className="size-4 text-primary" aria-hidden />
            {t("dashboard.total_balance")}
          </h2>
          <p className="mt-2 wrap-anywhere font-semibold font-serif text-4xl tabular-nums tracking-tight sm:text-5xl">
            {money(data.total_balance)}
          </p>
        </div>
        {(isComparison || history.length > 1) && (
          <fieldset className="join">
            <legend className="sr-only">
              {t(isComparison ? "dashboard.comparison_period" : "dashboard.balance_period")}
            </legend>
            {selectableRanges.map((length) => (
              <button
                type="button"
                key={length}
                aria-pressed={activeRange === length}
                className={cn(
                  "btn join-item btn-sm",
                  activeRange === length ? "btn-primary" : "btn-ghost",
                )}
                onClick={() => (isComparison ? setComparisonRange(length) : setRange(length))}
              >
                {t("dashboard.short_months", { count: length })}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <fieldset className="mt-4 flex flex-wrap gap-1">
        <legend className="sr-only">{t("dashboard.balance_mode")}</legend>
        {(["history", "comparison"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={mode === option}
            className={cn("btn btn-sm", mode === option ? "btn-soft btn-primary" : "btn-ghost")}
            onClick={() => setMode(option)}
          >
            {t(option === "history" ? "dashboard.balance_history" : "dashboard.compare_months")}
          </button>
        ))}
      </fieldset>
      {isComparison ? (
        <BalanceComparison currency={data.base_currency} range={comparisonRange} />
      ) : (
        history.length > 1 && (
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <span className="text-base-content/65">{t("dashboard.net_worth")}</span>
              {active && (
                <span className="tabular-nums">
                  {monthLabel(active.month, locale)} · {money(active.balance)}
                </span>
              )}
            </div>
            <DashboardLineChart
              className="mt-2 h-28"
              series={[
                {
                  key: "balance",
                  points,
                  stroke: "stroke-primary",
                  fill: "fill-primary/12",
                  dot: "bg-primary",
                },
              ]}
              labels={history.map(
                (point) => `${monthLabel(point.month, locale)} · ${money(point.balance)}`,
              )}
              activeIndex={activeIndex}
              onSelect={(index) => setSelected(history[index]?.month)}
            />
            <div className="mt-1 flex justify-between text-base-content/65 text-xs">
              {history[0] && <span>{monthLabel(history[0].month, locale)}</span>}
              {history.at(-1) && <span>{monthLabel(history.at(-1)?.month ?? "", locale)}</span>}
            </div>
          </div>
        )
      )}
    </section>
  );
}

function CashFlow({ data }: { data: DashboardData }) {
  const { t, locale } = useI18n();
  const [selected, setSelected] = useState<string>();
  if (data.trend.length === 0) return <Empty>{t("dashboard.no_chart_data")}</Empty>;

  // The trend and balance use the same server month. A month without flows is zero.
  const byMonth = new Map(data.trend.map((entry) => [entry.month, entry]));
  const months = data.net_worth.slice(-6).map(({ month }) => ({
    month,
    income: byMonth.get(month)?.income ?? 0,
    expense: byMonth.get(month)?.expense ?? 0,
  }));
  const selectedIndex = months.findIndex((entry) => entry.month === selected);
  const activeIndex = selectedIndex < 0 ? months.length - 1 : selectedIndex;
  const active = months[activeIndex];
  if (!active) return <Empty>{t("dashboard.no_chart_data")}</Empty>;

  const values = months.flatMap(({ income, expense }) => [income, expense]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const incomeLabel = t("dashboard.month_income");
  const expenseLabel = t("dashboard.month_expense");
  const money = (amount: number) => formatMoney(amount, data.base_currency, locale);
  const y = (value: number) =>
    plotHeight - 8 - ((value - low) / (high - low || 1)) * (plotHeight - 20);
  const project = (key: "income" | "expense") =>
    months.map((entry, index) => ({
      x: (index / Math.max(1, months.length - 1)) * plotWidth,
      y: y(entry[key]),
    }));

  return (
    <div>
      <dl className="mb-3 flex flex-wrap items-baseline gap-x-5 gap-y-2 text-sm">
        <div className="flex items-baseline gap-x-2">
          <dt className="flex items-center gap-1.5 text-base-content/70">
            <span className="size-2 rounded-full bg-success" aria-hidden />
            {incomeLabel}
          </dt>
          <dd className="font-medium tabular-nums">{money(active.income)}</dd>
        </div>
        <div className="flex items-baseline gap-x-2">
          <dt className="flex items-center gap-1.5 text-base-content/70">
            <span className="size-2 rounded-full bg-error" aria-hidden />
            {expenseLabel}
          </dt>
          <dd className="font-medium tabular-nums">{money(active.expense)}</dd>
        </div>
        <div className="ms-auto text-base-content/65 text-xs">
          {monthLabel(active.month, locale)}
        </div>
      </dl>
      <DashboardLineChart
        className="h-36 md:h-44"
        areaBaseline={y(0)}
        series={[
          {
            key: "income",
            points: project("income"),
            stroke: "stroke-success",
            fill: "fill-success/12",
            dot: "bg-success",
          },
          {
            key: "expense",
            points: project("expense"),
            stroke: "stroke-error",
            fill: "fill-error/8",
            dot: "bg-error",
          },
        ]}
        labels={months.map(
          (entry) =>
            `${monthLabel(entry.month, locale)}, ${incomeLabel} ${money(entry.income)}, ${expenseLabel} ${money(entry.expense)}`,
        )}
        activeIndex={activeIndex}
        onSelect={(index) => setSelected(months[index]?.month)}
      />
      <div className="mt-2 grid auto-cols-fr grid-flow-col gap-1 text-center text-base-content/65 text-xs">
        {months.map(({ month }, index) => (
          <span
            key={month}
            className={cn(index === activeIndex && "font-medium text-base-content")}
          >
            {monthLabel(month, locale)}
          </span>
        ))}
      </div>
    </div>
  );
}

function Month({ data }: { data: DashboardData }) {
  const { t, locale } = useI18n();
  const { income, expense, net } = data.month_summary;
  const month = monthLabel(data.recurring.window.from.slice(0, 7), locale);
  const labels = [
    {
      label: t("dashboard.month_income"),
      value: income,
      tone: "text-success",
      Icon: ArrowDownLeft,
    },
    { label: t("dashboard.month_expense"), value: expense, tone: "text-error", Icon: ArrowUpRight },
    {
      label: t("dashboard.month_net"),
      value: net,
      tone: net < 0 ? "text-error" : "text-primary",
      Icon: CircleDollarSign,
    },
  ];

  return (
    <section className="min-w-0 rounded-box border border-base-300 bg-base-100 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <h2 className="font-semibold font-serif text-lg">{t("dashboard.month_overview")}</h2>
        <span className="text-base-content/65 text-sm">{month}</span>
      </div>
      <dl className="mt-3 divide-y divide-base-300">
        {labels.map(({ label, value, tone, Icon }) => (
          <div key={label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
            <dt className="flex items-center gap-2 text-sm">
              <Icon className={cn("size-4 shrink-0", tone)} aria-hidden />
              {label}
            </dt>
            <dd
              className={cn(
                "max-w-[12rem] wrap-anywhere text-end font-semibold tabular-nums",
                tone,
              )}
            >
              {formatMoney(value, data.base_currency, locale)}
            </dd>
          </div>
        ))}
      </dl>
      {data.debts_summary.count > 0 && (
        <Link
          className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 rounded-field bg-base-200 px-3 py-2 text-sm hover:bg-base-300"
          href="/debts"
        >
          <span>{t("dashboard.unpaid_debts")}</span>
          <span className="font-medium tabular-nums">
            {formatMoney(data.debts_summary.owed, data.base_currency, locale)}
          </span>
        </Link>
      )}
    </section>
  );
}

function Categories({ day, currency }: { day: string; currency: string }) {
  const { t, locale } = useI18n();
  const { result, retry } = useDashboardRequest<CategoryRow[]>(
    `/reports/by-category?from=${day.slice(0, 7)}-01&to=${day}&base_currency=${encodeURIComponent(currency)}`,
  );
  const rows =
    result && "data" in result
      ? result.data
          .filter((row) => row.type === "expense" && Number(row.total) > 0)
          .slice(0, 5)
          .map((row) => ({
            key: String(row.id ?? "none"),
            label: row.name ?? t("transactions.no_category"),
            color: row.color,
            value: Number(row.total),
            share: row.percentage,
          }))
      : [];
  return (
    <Panel title={t("dashboard.expenses_by_category")} href="/reports" icon={ChartNoAxesCombined}>
      {!result ? (
        <SkeletonBlock className="h-32" />
      ) : "error" in result ? (
        <RequestError error={result.error} retry={retry} />
      ) : rows.length ? (
        <BreakdownBars rows={rows} locale={locale} currency={currency} />
      ) : (
        <Empty>{t("dashboard.no_chart_data")}</Empty>
      )}
    </Panel>
  );
}

interface ProgressItem {
  id: number;
  label: string;
  progress: number;
  amount: Money;
  target: Money;
  currency: string;
}

function Planning({ kind }: { kind: "budgets" | "goals" }) {
  const { t, locale } = useI18n();
  const isBudget = kind === "budgets";
  const { result, retry } = useDashboardRequest<Array<Budget | Goal>>(`/${kind}`);
  const rows: ProgressItem[] =
    result && "data" in result
      ? result.data.map((item) =>
          "spent" in item
            ? {
                id: item.id,
                label:
                  item.category_name ||
                  item.tags.map((tag) => tag.name).join(", ") ||
                  t("nav.budgets"),
                progress: item.progress,
                amount: item.spent,
                target: item.amount,
                currency: item.currency,
              }
            : {
                id: item.id,
                label: item.name,
                progress: item.progress,
                amount: item.current_amount,
                target: item.target_amount,
                currency: item.currency,
              },
        )
      : [];
  if (isBudget) rows.sort((a, b) => b.progress - a.progress);

  return (
    <Panel
      title={t(isBudget ? "nav.budgets" : "nav.goals")}
      href={`/${kind}`}
      icon={isBudget ? Wallet : Target}
    >
      {!result ? (
        <SkeletonBlock className="h-32" />
      ) : "error" in result ? (
        <RequestError error={result.error} retry={retry} />
      ) : rows.length ? (
        <ul className="space-y-4">
          {rows.slice(0, 3).map((item) => {
            const tone =
              isBudget && item.progress >= 100
                ? "progress-error"
                : isBudget && item.progress >= 80
                  ? "progress-warning"
                  : "progress-primary";
            return (
              <li key={item.id}>
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm">
                  <span className="min-w-0 wrap-anywhere font-medium">{item.label}</span>
                  <span className="tabular-nums text-base-content/70">
                    {formatMoney(item.amount, item.currency, locale)} /{" "}
                    {formatMoney(item.target, item.currency, locale)}
                  </span>
                </div>
                <progress
                  className={cn("progress h-1.5 w-full", tone)}
                  max={100}
                  value={Math.max(0, Math.min(100, item.progress))}
                  aria-label={item.label}
                  aria-valuetext={t("dashboard.progress_value", { count: item.progress })}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>{t(isBudget ? "budgets.empty" : "goals.empty")}</Empty>
      )}
    </Panel>
  );
}

function ActivityRow({
  title,
  detail,
  amount,
  tone,
}: {
  title: string;
  detail?: string;
  amount: string;
  tone?: string;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-3 py-2.5">
      <div className="min-w-0">
        <span className="block wrap-anywhere font-medium text-sm">{title}</span>
        {detail && (
          <span className="block wrap-anywhere text-base-content/65 text-xs">{detail}</span>
        )}
      </div>
      <span
        className={cn(
          "max-w-[12rem] wrap-anywhere text-end font-medium text-sm tabular-nums",
          tone,
        )}
      >
        {amount}
      </span>
    </li>
  );
}

function activityAmount(item: Activity, currency: string | null | undefined, locale: Locale) {
  if (item.amount === undefined) return "—";
  const value = Number(item.amount);
  const absolute = currency
    ? formatMoney(Math.abs(value), currency, locale)
    : formatNumber(Math.abs(value), locale);
  if (item.type === "expense") return `−${absolute}`;
  if (item.type === "income") return `+${absolute}`;
  return value < 0 ? `−${absolute}` : absolute;
}

const rowsClass = "divide-y divide-base-300 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0";

export default function DashboardPage() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const base = user?.base_currency ?? "USD";
  const { result, retry } = useDashboardRequest<DashboardData>(
    `/reports/dashboard?base_currency=${encodeURIComponent(base)}`,
  );

  if (!result) {
    return (
      <div className="flex flex-col gap-5">
        <SkeletonHeader action />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <SkeletonBlock className="h-64" />
          <SkeletonBlock className="h-64" />
        </div>
        <SkeletonRows rows={5} />
      </div>
    );
  }

  if ("error" in result) return <RequestError error={result.error} retry={retry} />;
  const { data } = result;

  if (data.accounts.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-box border border-base-300 bg-base-100 px-5 py-12 text-center">
        <Wallet className="size-8 text-primary" aria-hidden />
        <h1 className="font-semibold font-serif text-2xl">{t("nav.dashboard")}</h1>
        <p className="max-w-sm text-base-content/70 text-sm">{t("dashboard.no_data_desc")}</p>
        <Link href="/accounts" className="btn btn-primary">
          {t("dashboard.open_accounts")}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    );
  }

  const accounts = data.accounts.filter((account) => !account.is_archived);
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-3xl tracking-tight">{t("nav.dashboard")}</h1>
        <Link href="/transactions?new=1" className="btn btn-primary btn-sm sm:btn-md">
          <Plus className="size-4" aria-hidden />
          {t("dashboard.add_transaction")}
        </Link>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Balance data={data} />
        <Month data={data} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Panel
            title={t("dashboard.income_vs_expense")}
            href="/reports"
            icon={ChartNoAxesCombined}
          >
            <CashFlow data={data} />
          </Panel>
          <Panel
            title={t("dashboard.recent_activity")}
            href="/transactions"
            icon={CircleDollarSign}
          >
            {data.recent_transactions.length ? (
              <ul className={rowsClass}>
                {data.recent_transactions.map((item) => (
                  <ActivityRow
                    key={item.id}
                    title={item.note || item.category_name || t("transactions.no_category")}
                    detail={[item.account_name, formatDate(item.date, locale)]
                      .filter(Boolean)
                      .join(" · ")}
                    amount={activityAmount(item, item.account_currency, locale)}
                    tone={item.type === "income" ? "text-success" : undefined}
                  />
                ))}
              </ul>
            ) : (
              <Empty>{t("transactions.empty")}</Empty>
            )}
          </Panel>
          <Planning kind="budgets" />
        </div>

        <div className="grid min-w-0 gap-4">
          <Panel title={t("nav.accounts")} href="/accounts" icon={Wallet}>
            {accounts.length ? (
              <ul className={rowsClass}>
                {accounts.slice(0, 5).map((account) => (
                  <ActivityRow
                    key={account.id}
                    title={account.name}
                    detail={account.currency}
                    amount={formatMoney(
                      account.balance,
                      account.currency,
                      locale,
                      account.type === "crypto",
                    )}
                  />
                ))}
              </ul>
            ) : (
              <Empty>{t("dashboard.no_active_accounts")}</Empty>
            )}
          </Panel>
          <Panel
            title={t("dashboard.upcoming_occurrences")}
            href="/recurring/calendar"
            icon={CalendarClock}
          >
            {data.recurring.upcoming.length ? (
              <ul className={rowsClass}>
                {data.recurring.upcoming.slice(0, 4).map((item) => (
                  <ActivityRow
                    key={
                      item.kind === "debt_installment"
                        ? `installment:${item.installment_id}`
                        : `rule:${item.rule_id}:${item.date}`
                    }
                    title={item.name || t("dashboard.upcoming_occurrences")}
                    detail={formatDate(item.date, locale)}
                    amount={activityAmount(item, item.currency, locale)}
                  />
                ))}
              </ul>
            ) : (
              <Empty>{t("dashboard.no_upcoming")}</Empty>
            )}
            {data.recurring.active_count > 0 && (
              <p className="mt-3 border-base-300 border-t pt-3 text-base-content/70 text-sm">
                {t("dashboard.monthly_commitments")}:{" "}
                {formatMoney(data.recurring.monthly_commitments, data.base_currency, locale)}
              </p>
            )}
          </Panel>
          <Categories day={data.recurring.window.from} currency={data.base_currency} />
          <Planning kind="goals" />
        </div>
      </div>
    </div>
  );
}
