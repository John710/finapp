"use client";

/**
 * FinApp web — the recurring rules.
 *
 * One request (`GET /recurring`) brings the rules with everything the list shows: the account and
 * category names, the schedule, the next occurrence and the status the API derives from today's
 * date. A second one (`GET /recurring/occurrences`) projects the next two months, which the section
 * below the list reads as "what is coming".
 *
 * The filters and the amount mode are local: the endpoint has no filter parameters, so the whole
 * list arrives once and the screen narrows it in the browser. Editing goes through the shared
 * window, and paying, skipping or pausing a rule moves the ledger, so the list and the projection
 * are re-read afterwards.
 */

import { CalendarDays, Pencil, Plus, RefreshCw, Repeat, Share2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { RuleForm } from "@/components/recurring/rule-form";
import {
  addDays,
  isIncoming,
  type Occurrence,
  type OccurrenceWindow,
  type RecurringRule,
  RULE_STATUSES,
  type RuleStatus,
  ruleTitle,
  scheduleLabel,
  todayValue,
} from "@/components/recurring/types";
import { ShareModal } from "@/components/share-modal";
import { SkeletonRows } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/i18n/client";
import { useLookups } from "@/lib/use-lookups";

/** How far ahead the "upcoming" section looks. */
const HORIZON_DAYS = 60;

/** How many of those occurrences are listed. */
const UPCOMING_LIMIT = 12;

type AmountMode = "occurrence" | "monthly" | "yearly";

const AMOUNT_MODES: AmountMode[] = ["occurrence", "monthly", "yearly"];

const STATUS_CLASS: Record<RuleStatus, string> = {
  overdue: "badge-error",
  due_today: "badge-warning",
  paused: "badge-ghost",
  finished: "badge-ghost",
  scheduled: "badge-primary",
};

interface RuleFilters {
  search: string;
  status: string;
  type: string;
  account_id: string;
  category_id: string;
  sort: string;
}

const NO_FILTERS: RuleFilters = {
  search: "",
  status: "",
  type: "",
  account_id: "",
  category_id: "",
  sort: "next",
};

export default function RecurringPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { accounts, categories } = useLookups();

  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [filters, setFilters] = useState<RuleFilters>(NO_FILTERS);
  const [amountMode, setAmountMode] = useState<AmountMode>("monthly");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRule | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [sharing, setSharing] = useState<RecurringRule | null>(null);

  // Both are day strings: the same day keeps the same value, so the effect below does not re-run.
  const today = todayValue();
  const horizon = addDays(today, HORIZON_DAYS);

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision is the trigger that reloads after a write
  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const [ruleList, projection] = await Promise.all([
          api<RecurringRule[]>("/recurring"),
          api<OccurrenceWindow>(`/recurring/occurrences?from=${today}&to=${horizon}`),
        ]);
        if (!active) return;
        setRules(ruleList);
        setOccurrences(projection.occurrences);
        setError(null);
      } catch (err) {
        if (active) setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [revision, today, horizon, t]);

  const amountOf = useCallback(
    (rule: RecurringRule): string => {
      if (amountMode === "occurrence") return formatMoney(rule.amount, rule.currency, locale);
      const monthly = Number(rule.monthly_equivalent ?? rule.amount);
      const value = amountMode === "yearly" ? monthly * 12 : monthly;
      return `${formatMoney(value, rule.currency, locale)} ${t(`recurring.period.${amountMode}`)}`;
    },
    [amountMode, locale, t],
  );

  const visibleRules = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const rows = rules.filter((rule) => {
      if (filters.status && rule.status !== filters.status) return false;
      if (filters.type && rule.type !== filters.type) return false;
      if (filters.account_id && String(rule.account_id) !== filters.account_id) return false;
      if (filters.category_id && String(rule.category_id) !== filters.category_id) return false;
      if (!query) return true;
      const haystack =
        `${ruleTitle(rule, t)} ${rule.account_name ?? ""} ${rule.category_name ?? ""}`.toLowerCase();
      return haystack.includes(query);
    });
    const equivalent = (rule: RecurringRule) =>
      amountMode === "occurrence" ? Number(rule.amount) : Number(rule.monthly_equivalent ?? 0);
    return rows.sort((a, b) => {
      if (filters.sort === "amount") return equivalent(b) - equivalent(a);
      if (filters.sort === "name") return ruleTitle(a, t).localeCompare(ruleTitle(b, t));
      return String(a.due_date ?? a.next_date).localeCompare(String(b.due_date ?? b.next_date));
    });
  }, [rules, filters, amountMode, t]);

  // Only what is still ahead: an occurrence already paid or skipped is not "coming".
  const upcoming = useMemo(
    () => occurrences.filter((row) => !row.paid && !row.skipped).slice(0, UPCOMING_LIMIT),
    [occurrences],
  );

  const openCreate = useCallback(() => {
    setEditing(null);
    setFormOpen(true);
  }, []);

  const openEdit = useCallback((rule: RecurringRule) => {
    setEditing(rule);
    setFormOpen(true);
  }, []);

  const remove = useCallback(
    async (rule: RecurringRule) => {
      const agreed = await confirm({ description: t("common.confirm_delete"), danger: true });
      if (!agreed) return;
      try {
        await api(`/recurring/${rule.id}`, { method: "DELETE" });
        toast.success(t("common.deleted"));
        refresh();
      } catch (err) {
        toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
      }
    },
    [confirm, t, toast, refresh],
  );

  /** Every action that moves the ledger goes through here, so only one runs at a time. */
  const withBusy = useCallback(
    async (rule: RecurringRule, work: () => Promise<unknown>, message: string) => {
      if (busy !== null) return;
      setBusy(rule.id);
      try {
        await work();
        toast.success(message);
        refresh();
      } catch (err) {
        toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        setBusy(null);
      }
    },
    [busy, toast, refresh, t],
  );

  const toggleActive = useCallback(
    (rule: RecurringRule) =>
      void withBusy(
        rule,
        () =>
          api(`/recurring/${rule.id}`, {
            method: "PATCH",
            body: { is_active: !rule.is_active },
          }),
        t("common.saved"),
      ),
    [withBusy, t],
  );

  const pay = useCallback(
    (rule: RecurringRule) => {
      // The occurrence the schedule sits on: overdue rules point backwards from today.
      const date = rule.due_date ?? rule.next_date;
      void withBusy(
        rule,
        () =>
          api("/recurring/occurrences/pay", {
            method: "POST",
            body: { rule_id: rule.id, date },
          }),
        t("recurring.paid_toast", { date: formatDate(date, locale) }),
      );
    },
    [withBusy, t, locale],
  );

  const skip = useCallback(
    (rule: RecurringRule) => {
      const date = rule.due_date ?? rule.next_date;
      void withBusy(
        rule,
        () =>
          api("/recurring/occurrences/skip", {
            method: "POST",
            body: { rule_id: rule.id, date },
          }),
        t("recurring.skipped_toast", { date: formatDate(date, locale) }),
      );
    },
    [withBusy, t, locale],
  );

  const runNow = useCallback(
    (rule: RecurringRule) =>
      void withBusy(
        rule,
        () => api(`/recurring/${rule.id}/run-now`, { method: "POST" }),
        t("recurring.ran_toast"),
      ),
    [withBusy, t],
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("recurring.title")}</h1>
        <div className="flex gap-2">
          <Link href="/recurring/calendar" className="btn btn-ghost btn-sm">
            <CalendarDays className="size-4" />
            {t("nav.calendar")}
          </Link>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            <Plus className="size-4" />
            {t("common.add")}
          </button>
        </div>
      </div>

      <section className="grid items-end gap-3 rounded-box border border-base-300 bg-base-100 p-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("common.search")}</span>
          <input
            className="input w-full"
            type="search"
            value={filters.search}
            placeholder={t("transactions.note")}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("recurring.filters.status")}</span>
          <select
            className="select w-full"
            value={filters.status}
            onChange={(event) => setFilters({ ...filters, status: event.target.value })}
          >
            <option value="">{t("recurring.filters.status")}</option>
            {RULE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`recurring.status.${status}`)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("common.type")}</span>
          <select
            className="select w-full"
            value={filters.type}
            onChange={(event) => setFilters({ ...filters, type: event.target.value })}
          >
            <option value="">{t("common.all")}</option>
            <option value="expense">{t("categories.types.expense")}</option>
            <option value="income">{t("categories.types.income")}</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("accounts.title")}</span>
          <select
            className="select w-full"
            value={filters.account_id}
            onChange={(event) => setFilters({ ...filters, account_id: event.target.value })}
          >
            <option value="">{t("common.all")}</option>
            {accounts.map((account) => (
              <option key={account.id} value={String(account.id)}>
                {account.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("categories.title")}</span>
          <select
            className="select w-full"
            value={filters.category_id}
            onChange={(event) => setFilters({ ...filters, category_id: event.target.value })}
          >
            <option value="">{t("common.all")}</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-base-content/60">{t("recurring.sorts.label")}</span>
          <select
            className="select w-full"
            value={filters.sort}
            onChange={(event) => setFilters({ ...filters, sort: event.target.value })}
          >
            <option value="next">{t("recurring.sorts.next")}</option>
            <option value="amount">{t("recurring.sorts.amount")}</option>
            <option value="name">{t("recurring.sorts.name")}</option>
          </select>
        </label>

        <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3">
          <div className="flex gap-1 rounded-field bg-base-200 p-1">
            {AMOUNT_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={amountMode === mode}
                onClick={() => setAmountMode(mode)}
                className={cn(
                  "rounded-selector px-2.5 py-1 text-xs transition-colors",
                  amountMode === mode
                    ? "bg-base-100 font-medium shadow-sm"
                    : "text-base-content/60",
                )}
              >
                {t(`recurring.amount_modes.${mode}`)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setFilters(NO_FILTERS);
              setAmountMode("monthly");
            }}
          >
            {t("common.reset_filters")}
          </button>
        </div>
      </section>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonRows rows={6} />
      ) : rules.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("recurring.empty")}</p>
      ) : visibleRules.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visibleRules.map((rule) => {
            const due = rule.due_date ?? rule.next_date;
            const actionable =
              rule.is_owner !== false && rule.status !== "finished" && Boolean(due);
            return (
              <li
                key={rule.id}
                className={cn(
                  "flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4",
                  (rule.status === "paused" || rule.status === "finished") && "opacity-60",
                )}
              >
                <div className="flex flex-wrap items-start gap-3">
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-field",
                      rule.type === "income"
                        ? "bg-success/15 text-success"
                        : "bg-error/15 text-error",
                    )}
                  >
                    <Repeat className="size-5" />
                  </span>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{ruleTitle(rule, t)}</span>
                      <span className={cn("badge badge-sm", STATUS_CLASS[rule.status])}>
                        {t(`recurring.status.${rule.status}`)}
                      </span>
                      {rule.is_shared && (
                        <span className="badge badge-sm badge-ghost">
                          {t("sharing.shared_badge")}
                        </span>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 text-base-content/60 text-sm">
                      <span className="tabular-nums">{amountOf(rule)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{rule.account_name ?? ""}</span>
                      {rule.category_name && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{rule.category_name}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{scheduleLabel(t, rule)}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 text-base-content/50 text-xs">
                      <span>
                        {rule.status === "overdue"
                          ? `${t("recurring.due")}: ${formatDate(due, locale)}`
                          : `${t("recurring.next")}: ${formatDate(
                              rule.next_occurrence ?? rule.next_date,
                              locale,
                            )}`}
                      </span>
                      {rule.occurrences_paid > 0 && (
                        <span>· {t("recurring.paid_count", { count: rule.occurrences_paid })}</span>
                      )}
                      {rule.owner_login && <span>· @{rule.owner_login}</span>}
                    </span>
                  </div>

                  <span className="flex shrink-0 items-center gap-1">
                    {rule.is_owner !== false && (
                      <Tooltip label={t("sharing.title")}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-square"
                          aria-label={t("sharing.title")}
                          onClick={() => setSharing(rule)}
                        >
                          <Share2 className="size-4" />
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip label={t("common.edit")}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-square"
                        aria-label={t("common.edit")}
                        onClick={() => openEdit(rule)}
                      >
                        <Pencil className="size-4" />
                      </button>
                    </Tooltip>
                    <Tooltip label={t("recurring.toggle_active")}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.is_active}
                        aria-label={t("recurring.toggle_active")}
                        disabled={busy === rule.id}
                        onClick={() => toggleActive(rule)}
                        className={cn(
                          "relative h-6 w-11 rounded-full transition-colors",
                          rule.is_active ? "bg-primary" : "bg-base-300",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-1 size-4 rounded-full bg-base-100 shadow transition-all",
                            rule.is_active ? "right-1" : "left-1",
                          )}
                        />
                      </button>
                    </Tooltip>
                    <Tooltip label={t("common.delete")}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-square text-error"
                        aria-label={t("common.delete")}
                        onClick={() => void remove(rule)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </Tooltip>
                  </span>
                </div>

                {actionable && (
                  <div className="flex flex-wrap items-center gap-2 border-base-300 border-t pt-3">
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={busy === rule.id}
                      onClick={() => pay(rule)}
                    >
                      {t("recurring.actions.pay")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={busy === rule.id}
                      onClick={() => skip(rule)}
                    >
                      {t("recurring.actions.skip")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={busy === rule.id}
                      onClick={() => runNow(rule)}
                    >
                      <RefreshCw className="size-3.5" />
                      {t("recurring.actions.run_now")}
                    </button>
                    <span className="text-base-content/50 text-xs tabular-nums">
                      {formatDate(due, locale)}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("dashboard.upcoming_occurrences")}</h2>
        {upcoming.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
            {upcoming.map((row) => (
              <li
                key={`${row.kind}-${row.rule_id ?? row.installment_id}-${row.date}`}
                className="flex items-center gap-3 px-4 py-2.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{row.name}</span>
                  <span className="block truncate text-base-content/60 text-xs">
                    {formatDate(row.date, locale)}
                    {row.account_name ? ` · ${row.account_name}` : ""}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 text-sm tabular-nums",
                    isIncoming(row) ? "text-success" : "text-base-content",
                  )}
                >
                  {isIncoming(row) ? "+" : "−"}
                  {formatMoney(row.amount, row.currency, locale)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RuleForm
        open={formOpen}
        rule={editing}
        accounts={accounts}
        categories={categories}
        onClose={() => setFormOpen(false)}
        onSaved={refresh}
      />

      <ShareModal
        open={sharing !== null}
        entityType="recurring"
        entityId={sharing?.id ?? null}
        entityLabel={sharing ? ruleTitle(sharing, t) : undefined}
        editable={sharing ? sharing.is_owner !== false : true}
        onClose={() => setSharing(null)}
        onSaved={refresh}
      />
    </div>
  );
}
