"use client";

/**
 * FinApp web — the savings goals (ADR 0003).
 *
 * One request (`GET /goals`) brings every goal with the computed fields the API derives from the
 * ledger: the current amount (the linked account's balance, the debt's paid-off sum, or the typed
 * starting amount), the progress, the current monthly pace with the projected reach date, the
 * monthly amount still needed for a deadline, and a year of monthly history for the sparkline.
 * A goal tracks manually, by an account, or by a debt payoff.
 */

import { Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { type Account, canManage } from "@/lib/accounts";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { formatDay, formatMoney } from "@/lib/format";
import { useI18n, useT } from "@/i18n/client";

const TRACKINGS = ["manual", "account", "debt"] as const;
type Tracking = (typeof TRACKINGS)[number];

interface GoalHistoryPoint {
  month: string;
  amount: number;
}

/** A goal as `GET /goals` returns it, with the computed fields the API adds. */
interface Goal {
  id: number;
  name: string;
  target_amount: string | number;
  initial_amount: string | number;
  currency: string;
  target_date: string | null;
  tracking_type: Tracking;
  account_id: number | null;
  debt_id: number | null;
  archived_at: string | null;
  current_amount: number;
  progress: number;
  pace: number;
  projected_date: string | null;
  monthly_needed: number | null;
  remaining_amount: number;
  reached: boolean;
  history: GoalHistoryPoint[];
  account_name?: string | null;
  debt_name?: string | null;
}

/** The slice of a debt the form needs (the row `GET /debts` returns has more). */
interface DebtOption {
  id: number;
  name: string;
  owner_login?: string | null;
}

/** "1 234,56" and "1234.56" both mean the same amount to somebody typing it. */
function parseAmount(value: string): number {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

/** The amount as the form shows it: no trailing zeros, never in scientific notation. */
function amountText(value: string | number): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "";
  return amount.toFixed(12).replace(/\.?0+$/, "");
}

/** The monthly values as a tiny line chart; a single point draws nothing. */
function Sparkline({ points }: { points: GoalHistoryPoint[] }) {
  if (points.length < 2) return null;
  const amounts = points.map((point) => point.amount);
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  const range = max - min || 1;
  const coords = points
    .map((point, index) => {
      const x = (index / (points.length - 1)) * 100;
      const y = 34 - ((point.amount - min) / range) * 30;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 36"
      preserveAspectRatio="none"
      className="h-9 w-full text-primary"
      aria-hidden="true"
    >
      <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function GoalCard({
  goal,
  onEdit,
  onDelete,
  onRestore,
}: {
  goal: Goal;
  onEdit: (goal: Goal) => void;
  onDelete: (goal: Goal) => void;
  onRestore: (goal: Goal) => void;
}) {
  const { t, locale } = useI18n();
  const target = Number(goal.target_amount);
  const trackingLabel =
    goal.tracking_type === "account"
      ? (goal.account_name ?? t("goals.account"))
      : goal.tracking_type === "debt"
        ? (goal.debt_name ?? t("goals.debt"))
        : t("goals.tracking_manual");

  return (
    <article className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="truncate font-semibold">{goal.name}</span>
          <span className="rounded-field bg-base-200 px-2 py-0.5 text-base-content/70 text-xs">
            {trackingLabel}
          </span>
          {goal.archived_at && (
            <span className="rounded-field bg-base-200 px-2 py-0.5 text-base-content/60 text-xs">
              {t("goals.archived_badge")}
            </span>
          )}
        </div>
        <span className="shrink-0 whitespace-nowrap text-base-content/60 text-xs">
          {goal.target_date ? formatDay(goal.target_date, locale) : ""}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="tabular-nums">
          {formatMoney(goal.current_amount, goal.currency, locale)} /{" "}
          {formatMoney(target, goal.currency, locale)}
        </span>
        <span
          className={cn("font-medium tabular-nums", goal.reached ? "text-success" : "text-primary")}
        >
          {goal.progress}%
        </span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-base-200">
        <div
          className={cn("h-full rounded-full", goal.reached ? "bg-success" : "bg-primary")}
          style={{ width: `${Math.min(goal.progress, 100)}%` }}
        />
      </div>

      <Sparkline points={goal.history} />

      {goal.reached ? (
        <p className="text-success text-xs">{t("goals.reached")}</p>
      ) : (
        <>
          {goal.tracking_type !== "manual" && (
            <p className="text-base-content/70 text-xs">
              {t("goals.pace", {
                amount: formatMoney(goal.pace, goal.currency, locale),
              })}
              {" · "}
              {goal.projected_date
                ? t("goals.projected", {
                    date: formatDay(goal.projected_date, locale),
                  })
                : t("goals.no_pace")}
            </p>
          )}
          {goal.monthly_needed !== null && (
            <p className="text-xs">
              {t("goals.monthly_needed", {
                amount: formatMoney(goal.monthly_needed, goal.currency, locale),
              })}
            </p>
          )}
          <p className="text-base-content/60 text-xs">
            {t("goals.remaining", {
              amount: formatMoney(goal.remaining_amount, goal.currency, locale),
            })}
          </p>
        </>
      )}

      <div className="flex items-center gap-1.5">
        <span className="flex-1" />
        <Tooltip label={t("common.edit")}>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => onEdit(goal)}
            aria-label={t("common.edit")}
          >
            <Pencil className="size-3.5" />
          </button>
        </Tooltip>
        {goal.archived_at ? (
          <Tooltip label={t("common.restore")}>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onRestore(goal)}
              aria-label={t("common.restore")}
            >
              <Undo2 className="size-3.5" />
            </button>
          </Tooltip>
        ) : (
          <Tooltip label={t("common.delete")}>
            <button
              type="button"
              className="btn btn-ghost btn-xs text-error"
              onClick={() => onDelete(goal)}
              aria-label={t("common.delete")}
            >
              <Trash2 className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
    </article>
  );
}

function GoalFormModal({
  open,
  goal,
  accounts,
  debts,
  baseCurrency,
  onClose,
  onSaved,
}: {
  open: boolean;
  goal: Goal | null;
  accounts: Account[];
  debts: DebtOption[];
  baseCurrency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("0");
  const [initialAmount, setInitialAmount] = useState("0");
  const [currency, setCurrency] = useState(baseCurrency);
  const [targetDate, setTargetDate] = useState("");
  const [tracking, setTracking] = useState<Tracking>("manual");
  const [accountId, setAccountId] = useState("");
  const [debtId, setDebtId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The window is reused: it is filled from the goal it is opened for (or left empty).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setName(goal?.name ?? "");
    setTargetAmount(goal ? amountText(goal.target_amount) : "0");
    setInitialAmount(goal ? amountText(goal.initial_amount) : "0");
    setCurrency(goal?.currency ?? baseCurrency);
    setTargetDate(goal?.target_date ? String(goal.target_date).slice(0, 10) : "");
    setTracking(goal?.tracking_type ?? "manual");
    setAccountId(goal?.account_id ? String(goal.account_id) : "");
    setDebtId(goal?.debt_id ? String(goal.debt_id) : "");
  }, [open, goal, baseCurrency]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const value = parseAmount(targetAmount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("transactions.invalid_amount"));
      return;
    }

    setSaving(true);
    setError(null);

    const body: Record<string, unknown> = {
      name: name.trim(),
      target_amount: value,
      currency: currency.trim().toUpperCase(),
      target_date: targetDate || null,
      tracking_type: tracking,
      account_id: tracking === "account" && accountId ? Number(accountId) : null,
      debt_id: tracking === "debt" && debtId ? Number(debtId) : null,
    };
    if (tracking === "manual") {
      body.initial_amount = parseAmount(initialAmount) || 0;
    }

    try {
      if (goal) {
        await api(`/goals/${goal.id}`, { method: "PATCH", body });
      } else {
        await api("/goals", { method: "POST", body });
      }
      toast.success(t("common.saved"));
      onSaved();
      onClose();
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={goal ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t("goals.name")}>
          <input
            className="input w-full"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </FormField>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-base-content/60 text-sm">{t("goals.tracking")}</legend>
          <div className="flex gap-1 rounded-field bg-base-200 p-1">
            {TRACKINGS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={tracking === value}
                onClick={() => setTracking(value)}
                className={cn(
                  "flex-1 rounded-selector py-1.5 text-sm transition-colors",
                  tracking === value ? "bg-base-100 font-medium shadow-sm" : "text-base-content/60",
                )}
              >
                {t(`goals.tracking_${value}`)}
              </button>
            ))}
          </div>
        </fieldset>

        {tracking === "account" &&
          (accounts.length === 0 ? (
            <p className="text-base-content/60 text-sm">{t("goals.no_accounts")}</p>
          ) : (
            <FormField label={t("goals.account")}>
              <select
                className="select w-full"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                required
              >
                <option value="">{t("goals.account")}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </FormField>
          ))}

        {tracking === "debt" &&
          (debts.length === 0 ? (
            <p className="text-base-content/60 text-sm">{t("goals.no_debts")}</p>
          ) : (
            <FormField label={t("goals.debt")}>
              <select
                className="select w-full"
                value={debtId}
                onChange={(event) => setDebtId(event.target.value)}
                required
              >
                <option value="">{t("goals.debt")}</option>
                {debts.map((debt) => (
                  <option key={debt.id} value={debt.id}>
                    {debt.name}
                  </option>
                ))}
              </select>
            </FormField>
          ))}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("goals.target_amount")}>
            <input
              className="input w-full tabular-nums"
              type="text"
              inputMode="decimal"
              value={targetAmount}
              onChange={(event) => setTargetAmount(event.target.value)}
              required
            />
          </FormField>
          <FormField label={t("common.currency")}>
            <input
              className="input w-full uppercase"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              maxLength={10}
              required
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("goals.target_date")}>
            <input
              className="input w-full"
              type="date"
              value={targetDate}
              onChange={(event) => setTargetDate(event.target.value)}
            />
          </FormField>
          {tracking === "manual" && (
            <FormField label={t("goals.initial_amount")}>
              <input
                className="input w-full tabular-nums"
                type="text"
                inputMode="decimal"
                value={initialAmount}
                onChange={(event) => setInitialAmount(event.target.value)}
              />
            </FormField>
          )}
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t("common.loading") : t("common.save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function GoalsPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();

  const [goals, setGoals] = useState<Goal[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [debts, setDebts] = useState<DebtOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const base = user?.base_currency ?? "USD";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const path = showArchived ? "/goals?includeArchived=1" : "/goals";
      setGoals(await api<Goal[]>(path));
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [t, showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        const [accountRows, debtRows] = await Promise.all([
          api<Account[]>("/accounts"),
          api<DebtOption[]>("/debts"),
        ]);
        setAccounts(accountRows.filter(canManage));
        setDebts(debtRows.filter((debt) => !debt.owner_login));
      } catch {
        // The selects simply stay empty; saving surfaces the API error instead.
      }
    })();
  }, []);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(goal: Goal) {
    setEditing(goal);
    setFormOpen(true);
  }

  async function remove(goal: Goal) {
    const confirmed = await confirm({ description: t("common.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/goals/${goal.id}`, { method: "DELETE" });
      toast.success(t("common.deleted"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function restore(goal: Goal) {
    try {
      await api(`/goals/${goal.id}`, { method: "PATCH", body: { archived: false } });
      toast.success(t("common.saved"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("goals.title")}</h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={showArchived}
            className="btn btn-ghost btn-sm"
            onClick={() => setShowArchived((prev) => !prev)}
          >
            {t("goals.show_archived")}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
            <Plus className="size-4" />
            {t("common.add")}
          </button>
        </div>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : goals.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("goals.empty")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              onEdit={openEdit}
              onDelete={(item) => void remove(item)}
              onRestore={(item) => void restore(item)}
            />
          ))}
        </div>
      )}

      <GoalFormModal
        open={formOpen}
        goal={editing}
        accounts={accounts}
        debts={debts}
        baseCurrency={base}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />
    </div>
  );
}
