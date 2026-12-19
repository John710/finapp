"use client";

/**
 * FinApp web — the debts.
 *
 * One request (`GET /debts`) brings the whole list: what the person owes and what is owed to them,
 * each with the money paid back so far, what is left and, when the API holds one, the repayment
 * schedule of dated installments. The create/edit window is one form for both kinds of debt, and a
 * debt without a schedule can get one split into equal parts in the same window.
 */

import { ChevronDown, Landmark, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { LoanPanel } from "@/components/loans/loan-panel";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ShareModal } from "@/components/share-modal";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import type { Account } from "@/components/transactions/types";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n, useT } from "@/i18n/client";
import { useLookups } from "@/lib/use-lookups";

const TYPES = ["borrow", "lend"] as const;
type DebtType = (typeof TYPES)[number];

const UNITS = ["month", "week", "day"] as const;
type Unit = (typeof UNITS)[number];

type InstallmentStatus = "due" | "paid" | "skipped";
type InstallmentAction = "pay" | "skip" | "unpay" | "unskip";

/** One dated installment of a repayment schedule, as `GET /debts` returns it. */
interface Installment {
  id: number;
  due_date: string;
  amount: string | number;
  status: InstallmentStatus;
  paid_on: string | null;
  note: string | null;
}

/** A debt with the converted paid sum, what is left and its schedule. */
interface Debt {
  id: number;
  name: string;
  counterparty: string;
  amount: string | number;
  currency: string;
  type: DebtType;
  due_date: string | null;
  description: string | null;
  status: "active" | "paid";
  account_id: number | null;
  account_name?: string | null;
  /** The login of the person who shared the debt; null for one's own. */
  owner_login?: string | null;
  is_shared?: boolean;
  paid_amount: number;
  remaining: number;
  installments: Installment[];
}

/** What `DELETE /debts/:id` answers: the money it could not take back, if any. */
interface DeleteResult {
  kept_transactions?: number[];
  unmatched_payments?: unknown[];
}

/** What an installment in each state offers; each name is also its label and API call. */
const ACTIONS: Record<InstallmentStatus, InstallmentAction[]> = {
  due: ["pay", "skip"],
  paid: ["unpay"],
  skipped: ["unskip"],
};

const INSTALLMENT_TOAST: Record<InstallmentAction, string> = {
  pay: "debts.installments.paid_toast",
  skip: "debts.installments.skipped_toast",
  unpay: "debts.installments.unpaid_toast",
  unskip: "debts.installments.unskipped_toast",
};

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

/** Today as the date input wants it: the local day, not UTC. */
function today(): string {
  return new Date().toLocaleDateString("sv-SE");
}

function statusBadge(status: InstallmentStatus): string {
  if (status === "paid") return "badge-success";
  if (status === "skipped") return "badge-ghost";
  return "badge-primary";
}

function DebtCard({
  debt,
  onEdit,
  onDelete,
  onPay,
  onInstallment,
  onShare,
  onLoan,
}: {
  debt: Debt;
  onEdit: (debt: Debt) => void;
  onDelete: (debt: Debt) => void;
  onPay: (debt: Debt) => void;
  onInstallment: (item: Installment, action: InstallmentAction) => Promise<void>;
  onShare: (debt: Debt) => void;
  onLoan: (debt: Debt) => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  // A debt shared from somebody else carries their login: only its owner may change it.
  const manage = !debt.owner_login;
  const amount = Number(debt.amount);
  const paid = Number(debt.paid_amount);
  const percent = amount > 0 ? Math.min((paid / amount) * 100, 100) : 0;
  const paidCount = debt.installments.filter((item) => item.status === "paid").length;
  const direction = t(debt.type === "borrow" ? "debts.due_borrow" : "debts.due_lend");
  const due = debt.due_date ? `${direction} ${formatDate(debt.due_date, locale)}` : "";

  async function act(item: Installment, action: InstallmentAction) {
    if (busy !== null) return;
    setBusy(item.id);
    try {
      await onInstallment(item, action);
    } finally {
      setBusy(null);
    }
  }

  return (
    <article
      className={cn(
        "flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4",
        debt.status === "paid" && "opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full",
                debt.type === "borrow" ? "bg-error" : "bg-primary",
              )}
            />
            <span className="truncate font-medium">
              {t(debt.type === "borrow" ? "debts.i_owe" : "debts.they_owe")} {debt.counterparty}
            </span>
            {debt.status === "paid" && (
              <span className="badge badge-success badge-sm">{t("debts.status_paid")}</span>
            )}
            {debt.is_shared && (
              <Tooltip label={t("sharing.shared_badge")}>
                <Share2 className="size-3.5 shrink-0 text-primary" />
              </Tooltip>
            )}
          </span>
          <span className="truncate text-base-content/60 text-xs">
            {debt.name}
            {due && ` · ${due}`}
          </span>
        </div>
        <span className="shrink-0 font-semibold tabular-nums">
          {formatMoney(debt.remaining, debt.currency, locale)}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-base-200">
          <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
        </div>
        <span className="shrink-0 text-base-content/60 text-xs tabular-nums">
          {formatMoney(paid, debt.currency, locale)} / {formatMoney(amount, debt.currency, locale)}
        </span>
      </div>

      {debt.installments.length > 0 && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="flex items-center gap-1 self-start text-xs text-base-content/60"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {t("debts.installments.progress", {
              paid: paidCount,
              total: debt.installments.length,
            })}
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>

          {open && (
            <ul className="flex flex-col divide-y divide-base-300 rounded-field">
              {debt.installments.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{formatDate(item.due_date, locale)}</span>
                    <span className={cn("badge badge-sm", statusBadge(item.status))}>
                      {t(`debts.installments.status_${item.status}`)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        item.status === "skipped" && "text-base-content/50 line-through",
                      )}
                    >
                      {formatMoney(item.amount, debt.currency, locale)}
                    </span>
                    {manage && (
                      <span className="flex gap-1">
                        {ACTIONS[item.status].map((action) => (
                          <button
                            key={action}
                            type="button"
                            className="btn btn-ghost btn-xs"
                            disabled={busy !== null}
                            aria-label={t("debts.installments.row_action", {
                              action: t(`debts.installments.${action}`),
                              date: formatDate(item.due_date, locale),
                            })}
                            onClick={() => void act(item, action)}
                          >
                            {t(`debts.installments.${action}`)}
                          </button>
                        ))}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {debt.status !== "paid" && (
          <button type="button" className="btn btn-primary btn-xs" onClick={() => onPay(debt)}>
            {t("debts.pay")}
          </button>
        )}
        {debt.type === "borrow" && (
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => onLoan(debt)}>
            <Landmark className="size-3.5" />
            {t("loans.title")}
          </button>
        )}
        {debt.account_name && (
          <span className="truncate text-base-content/60 text-xs">{debt.account_name}</span>
        )}
        <span className="flex-1" />
        {debt.owner_login && <span className="text-primary text-xs">@{debt.owner_login}</span>}
        {manage && (
          <>
            <Tooltip label={t("sharing.title")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onShare(debt)}
                aria-label={t("sharing.title")}
              >
                <Share2 className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t("common.edit")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onEdit(debt)}
                aria-label={t("common.edit")}
              >
                <Pencil className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t("common.delete")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs text-error"
                onClick={() => onDelete(debt)}
                aria-label={t("common.delete")}
              >
                <Trash2 className="size-3.5" />
              </button>
            </Tooltip>
          </>
        )}
      </div>
    </article>
  );
}

function DebtFormModal({
  open,
  debt,
  accounts,
  baseCurrency,
  onClose,
  onSaved,
}: {
  open: boolean;
  debt: Debt | null;
  accounts: Account[];
  baseCurrency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [counterparty, setCounterparty] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [type, setType] = useState<DebtType>("borrow");
  const [dueDate, setDueDate] = useState("");
  const [accountId, setAccountId] = useState("");
  // The schedule the window would add: equal parts through the API's own split.
  const [scheduleOn, setScheduleOn] = useState(false);
  const [count, setCount] = useState("3");
  const [start, setStart] = useState(today());
  const [unit, setUnit] = useState<Unit>("month");
  const [step, setStep] = useState("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The window is reused: it is filled from the debt it is opened for (or left empty).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setEditingId(debt?.id ?? null);
    setCounterparty(debt?.counterparty ?? "");
    setName(debt?.name ?? "");
    setAmount(debt ? amountText(debt.amount) : "");
    setCurrency(debt?.currency ?? baseCurrency);
    setType(debt?.type ?? "borrow");
    setDueDate(debt?.due_date ? debt.due_date.slice(0, 10) : "");
    setAccountId(debt?.account_id ? String(debt.account_id) : "");
    setScheduleOn(false);
    setCount("3");
    setStart(debt?.due_date ? debt.due_date.slice(0, 10) : today());
    setUnit("month");
    setStep("1");
  }, [open, debt, baseCurrency]);

  // Money already paid back: the API refuses to change the booked fields (409), so they lock.
  const hasPayments = Boolean(debt && Number(debt.paid_amount) > 0);
  // A schedule that already exists is in the debt's amount and currency: both lock with it.
  const hasSchedule = Boolean(debt && debt.installments.length > 0);
  const lockSize = hasPayments || hasSchedule;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("debts.invalid_amount"));
      return;
    }
    if (scheduleOn) {
      const parts = Number(count);
      const every = Number(step);
      if (!Number.isInteger(parts) || parts < 1 || !start) {
        toast.error(t("debts.installments.error_invalid"));
        return;
      }
      if (!Number.isInteger(every) || every < 1) {
        toast.error(t("debts.installments.error_invalid"));
        return;
      }
    }

    const body: Record<string, unknown> = {
      name: name.trim(),
      counterparty: counterparty.trim(),
      amount: value,
      currency: currency.trim().toUpperCase(),
      type,
      description: debt?.description ?? "",
      account_id: accountId ? Number(accountId) : null,
    };
    if (dueDate) body.due_date = dueDate;

    setSaving(true);
    setError(null);

    try {
      // The debt and its schedule are two calls: a new debt only takes one through the PUT.
      let id = editingId;
      if (id) {
        await api(`/debts/${id}`, { method: "PATCH", body });
      } else {
        const created = await api<{ id: number }>("/debts", { method: "POST", body });
        id = created.id;
        // A retry edits the debt that now exists instead of creating a second one.
        setEditingId(id);
      }

      if (scheduleOn && id) {
        try {
          await api(`/debts/${id}/installments`, {
            method: "PUT",
            body: {
              split: { count: Number(count), start_date: start, unit, value: Number(step) },
            },
          });
          toast.success(t("debts.installments.saved_toast"));
        } catch (err) {
          // The debt itself is saved; only the schedule is not. Say so and keep the window open.
          toast.error(
            t("debts.installments.save_failed", {
              error: (err as { message?: string })?.message ?? t("common.error"),
            }),
          );
          onSaved();
          return;
        }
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
    <Modal open={open} title={editingId ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t("debts.counterparty")}>
          <input
            className="input w-full"
            value={counterparty}
            onChange={(event) => setCounterparty(event.target.value)}
            maxLength={200}
            required
          />
        </FormField>

        <FormField label={t("common.name")}>
          <input
            className="input w-full"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={200}
            required
          />
        </FormField>

        {hasPayments && (
          <p className="rounded-field bg-base-200 px-3 py-2 text-base-content/60 text-xs">
            {t("debts.locked_by_payments")}
          </p>
        )}
        {!hasPayments && hasSchedule && (
          <p className="rounded-field bg-base-200 px-3 py-2 text-base-content/60 text-xs">
            {t("debts.installments.locked_amount")}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("debts.amount")}>
            <input
              className="input w-full tabular-nums"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              disabled={lockSize}
              required
            />
          </FormField>
          <FormField label={t("common.currency")}>
            <input
              className="input w-full uppercase"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              maxLength={10}
              disabled={lockSize}
              required
            />
          </FormField>
        </div>

        <FormField label={t("debts.type")}>
          <select
            className="select w-full"
            value={type}
            onChange={(event) => setType(event.target.value as DebtType)}
            disabled={hasPayments}
          >
            {TYPES.map((value) => (
              <option key={value} value={value}>
                {t(value === "borrow" ? "debts.i_owe" : "debts.they_owe")}
              </option>
            ))}
          </select>
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("debts.due_date")}>
            <input
              className="input w-full"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </FormField>
          <FormField label={t("debts.account")}>
            <select
              className="select w-full"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              disabled={hasPayments}
            >
              <option value="">—</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        {!hasSchedule && (
          <section className="flex flex-col gap-3 rounded-field border border-base-300 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-sm">{t("debts.installments.title")}</span>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                aria-pressed={scheduleOn}
                onClick={() => setScheduleOn((value) => !value)}
              >
                {scheduleOn ? t("debts.installments.remove") : t("debts.installments.add")}
              </button>
            </div>

            {scheduleOn ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t("debts.installments.count")}>
                  <input
                    className="input w-full tabular-nums"
                    type="number"
                    min={1}
                    max={500}
                    value={count}
                    onChange={(event) => setCount(event.target.value)}
                  />
                </FormField>
                <FormField label={t("debts.installments.first_date")}>
                  <input
                    className="input w-full"
                    type="date"
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </FormField>
                <FormField label={t("debts.installments.step")}>
                  <input
                    className="input w-full tabular-nums"
                    type="number"
                    min={1}
                    max={366}
                    aria-label={t("debts.installments.step_value")}
                    value={step}
                    onChange={(event) => setStep(event.target.value)}
                  />
                </FormField>
                <FormField label={t("debts.installments.step_unit")}>
                  <select
                    className="select w-full"
                    value={unit}
                    onChange={(event) => setUnit(event.target.value as Unit)}
                  >
                    {UNITS.map((value) => (
                      <option key={value} value={value}>
                        {t(`debts.installments.unit_${value}`)}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
            ) : (
              <p className="text-base-content/60 text-xs">{t("debts.installments.hint")}</p>
            )}
          </section>
        )}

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

function PaymentModal({
  debt,
  accounts,
  baseCurrency,
  onClose,
  onSaved,
}: {
  debt: Debt;
  accounts: Account[];
  baseCurrency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [amount, setAmount] = useState(() => amountText(debt.remaining));
  const [currency, setCurrency] = useState(debt.currency || baseCurrency);
  const [accountId, setAccountId] = useState(debt.account_id ? String(debt.account_id) : "");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("debts.invalid_amount"));
      return;
    }

    setSaving(true);
    try {
      await api(`/debts/${debt.id}/payments`, {
        method: "POST",
        body: {
          amount: value,
          currency: currency.trim().toUpperCase(),
          note,
          account_id: accountId ? Number(accountId) : null,
        },
      });
      toast.success(t("common.saved"));
      onSaved();
      onClose();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open title={t("debts.pay")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("debts.pay_amount")}>
            <input
              className="input w-full tabular-nums"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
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

        <FormField label={t("debts.account")}>
          <select
            className="select w-full"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">—</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={t("transactions.note")}>
          <input
            className="input w-full"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={1000}
          />
        </FormField>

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

export default function DebtsPage() {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const { accounts } = useLookups();

  const [debts, setDebts] = useState<Debt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Debt | null>(null);
  const [payTarget, setPayTarget] = useState<Debt | null>(null);
  const [loanTarget, setLoanTarget] = useState<Debt | null>(null);
  const [sharing, setSharing] = useState<Debt | null>(null);

  const base = user?.base_currency ?? "USD";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setDebts(await api<Debt[]>("/debts"));
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(debt: Debt) {
    setEditing(debt);
    setFormOpen(true);
  }

  async function remove(debt: Debt) {
    const confirmed = await confirm({ description: t("debts.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      const result = await api<DeleteResult>(`/debts/${debt.id}`, { method: "DELETE" });
      // What the server could not take back stays on the accounts; say so instead of hiding it.
      const kept = result?.kept_transactions?.length ?? 0;
      const unmatched = result?.unmatched_payments?.length ?? 0;
      const notes: string[] = [];
      if (kept) notes.push(t("debts.delete_kept", { count: kept }));
      if (unmatched) notes.push(t("debts.delete_unmatched", { count: unmatched }));
      if (notes.length) toast.warning(notes.join("; "), 8000);
      toast.success(t("common.deleted"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function runInstallment(item: Installment, action: InstallmentAction) {
    try {
      if (action === "pay") {
        await api(`/debts/installments/${item.id}/pay`, { method: "POST", body: {} });
      } else if (action === "unpay") {
        await api(`/debts/installments/${item.id}/pay`, { method: "DELETE" });
      } else if (action === "skip") {
        await api(`/debts/installments/${item.id}/skip`, { method: "POST", body: {} });
      } else {
        await api(`/debts/installments/${item.id}/skip`, { method: "DELETE" });
      }
      toast.success(t(INSTALLMENT_TOAST[action], { date: formatDate(item.due_date, locale) }));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("debts.title")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("common.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : debts.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("debts.empty")}</p>
      ) : (
        TYPES.map((type) => {
          const items = debts.filter((debt) => debt.type === type);
          if (items.length === 0) return null;
          return (
            <section key={type} className="flex flex-col gap-3">
              <h2 className="font-semibold font-serif text-lg">
                {t(type === "borrow" ? "debts.i_owe" : "debts.they_owe")}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {items.map((debt) => (
                  <DebtCard
                    key={debt.id}
                    debt={debt}
                    onEdit={openEdit}
                    onDelete={(item) => void remove(item)}
                    onPay={setPayTarget}
                    onInstallment={runInstallment}
                    onShare={setSharing}
                    onLoan={setLoanTarget}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}

      <DebtFormModal
        open={formOpen}
        debt={editing}
        accounts={accounts}
        baseCurrency={base}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />

      {payTarget && (
        <PaymentModal
          debt={payTarget}
          accounts={accounts}
          baseCurrency={base}
          onClose={() => setPayTarget(null)}
          onSaved={() => void load()}
        />
      )}

      {loanTarget && (
        <LoanPanel
          debt={loanTarget}
          readOnly={Boolean(loanTarget.owner_login)}
          onClose={() => setLoanTarget(null)}
        />
      )}

      <ShareModal
        open={sharing !== null}
        entityType="debt"
        entityId={sharing?.id ?? null}
        entityLabel={sharing?.name}
        editable={sharing ? !sharing.owner_login : true}
        onClose={() => setSharing(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}
