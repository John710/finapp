"use client";

/**
 * FinApp web — the credit-card block of one account.
 *
 * The bank statement is the anchor: the block shows the debt the last
 * statement left plus the movements recorded since, the next payment, the
 * grace amount at risk and an interest estimate from the stored terms. Terms
 * and statements are edited here; the debt itself is never typed in by hand.
 */

import { CreditCard, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonRows } from "@/components/skeleton";
import { type Locale, useI18n } from "@/i18n/client";
import { type Account, canManage } from "@/lib/accounts";
import { api } from "@/lib/api";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CardTerms {
  id: number;
  account_id: number;
  credit_limit: string;
  grace_days: number;
  statement_day: number | null;
  payment_day: number | null;
  min_payment_percent: string | null;
  min_payment_floor: string | null;
  purchase_rate_bps: number | null;
  cash_rate_bps: number | null;
  day_count: string;
  rounding: string;
  payment_priority: string;
  note: string | null;
}

export interface CardStatement {
  id: number;
  account_id: number;
  period_start: string;
  period_end: string;
  opening_debt: string;
  closing_debt: string;
  interest_charged: string;
  fees_charged: string;
  min_payment: string | null;
  grace_due_amount: string | null;
  due_date: string | null;
  source: string;
  note: string | null;
}

export interface CardReconciliation {
  status: "matched" | "rounding" | "discrepancy";
  variance: string;
  opening_variance: string;
  interest_variance: string;
  fees_variance: string;
}

export interface CardDebt {
  as_of: string;
  anchor_statement_id: number | null;
  total_debt: string;
  pending_holds: string;
  available_limit: string | null;
  accrued_interest_estimate: string | null;
  grace_at_risk: string;
  next_payment: {
    statement_id: number;
    due_date: string;
    min_payment: string | null;
    grace_due_amount: string | null;
  } | null;
  latest_reconciliation: CardReconciliation | null;
}

const DAY_COUNTS = ["actual365", "actualActual"] as const;
const ROUNDINGS = ["half_up", "down", "up"] as const;
const PRIORITIES = [
  "fees_interest_principal",
  "interest_principal_fees",
  "principal_interest_fees",
] as const;

function amountText(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return number.toFixed(12).replace(/\.?0+$/, "");
}

function parseAmount(value: string): number {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

function today(): string {
  return new Date().toLocaleDateString("sv-SE");
}

function percentText(bps: number | null): string {
  return bps === null ? "" : String(bps / 100);
}

function rateText(bps: number | null, locale: Locale): string {
  return bps === null ? "—" : `${formatNumber(bps / 100, locale)}%`;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-field border border-base-300 bg-base-200/40 p-3">
      <span className="text-base-content/60 text-xs">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
      {hint && <span className="text-base-content/50 text-xs">{hint}</span>}
    </div>
  );
}

function TermsModal({
  account,
  terms,
  open,
  onClose,
  onSaved,
}: {
  account: Account;
  terms: CardTerms | null;
  open: boolean;
  onClose: () => void;
  onSaved: (terms: CardTerms | null) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();

  const [creditLimit, setCreditLimit] = useState("");
  const [graceDays, setGraceDays] = useState("0");
  const [statementDay, setStatementDay] = useState("");
  const [paymentDay, setPaymentDay] = useState("");
  const [minPercent, setMinPercent] = useState("");
  const [minFloor, setMinFloor] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");
  const [cashRate, setCashRate] = useState("");
  const [dayCount, setDayCount] = useState<string>("actual365");
  const [rounding, setRounding] = useState<string>("half_up");
  const [priority, setPriority] = useState<string>("fees_interest_principal");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCreditLimit(amountText(terms?.credit_limit));
    setGraceDays(String(terms?.grace_days ?? 0));
    setStatementDay(terms?.statement_day ? String(terms.statement_day) : "");
    setPaymentDay(terms?.payment_day ? String(terms.payment_day) : "");
    setMinPercent(amountText(terms?.min_payment_percent));
    setMinFloor(amountText(terms?.min_payment_floor));
    setPurchaseRate(percentText(terms?.purchase_rate_bps ?? null));
    setCashRate(percentText(terms?.cash_rate_bps ?? null));
    setDayCount(terms?.day_count ?? "actual365");
    setRounding(terms?.rounding ?? "half_up");
    setPriority(terms?.payment_priority ?? "fees_interest_principal");
    setNote(terms?.note ?? "");
  }, [open, terms]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const limit = parseAmount(creditLimit);
    if (!Number.isFinite(limit) || limit < 0) {
      toast.error(t("cards.terms_form.invalid_limit"));
      return;
    }
    const rate = (value: string): number | null => {
      if (!value.trim()) return null;
      const number = parseAmount(value);
      return Number.isFinite(number) ? number : Number.NaN;
    };
    const purchase = rate(purchaseRate);
    const cash = rate(cashRate);
    const badRate = (value: number | null) =>
      value !== null && (!Number.isFinite(value) || value < 0 || value > 100);
    if (badRate(purchase) || badRate(cash)) {
      toast.error(t("cards.terms_form.invalid_rate"));
      return;
    }

    const body = {
      credit_limit: limit,
      grace_days: Number(graceDays) || 0,
      statement_day: statementDay ? Number(statementDay) : null,
      payment_day: paymentDay ? Number(paymentDay) : null,
      min_payment_percent: minPercent.trim() ? parseAmount(minPercent) : null,
      min_payment_floor: minFloor.trim() ? parseAmount(minFloor) : null,
      purchase_rate_bps: purchase === null ? null : Math.round(purchase * 100),
      cash_rate_bps: cash === null ? null : Math.round(cash * 100),
      day_count: dayCount,
      rounding,
      payment_priority: priority,
      note: note.trim() ? note.trim() : null,
    };

    setSaving(true);
    try {
      const saved = await api<CardTerms>(`/accounts/${account.id}/card-terms`, {
        method: "PUT",
        body,
      });
      toast.success(t("common.saved"));
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const confirmed = await confirm({
      description: t("cards.delete_terms_confirm"),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api(`/accounts/${account.id}/card-terms`, { method: "DELETE" });
      toast.success(t("common.deleted"));
      onSaved(null);
      onClose();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <Modal
      open={open}
      title={terms ? t("cards.terms_form.title_edit") : t("cards.terms_form.title_new")}
      onClose={onClose}
      size="lg"
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("cards.terms_form.credit_limit")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={creditLimit}
              onChange={(event) => setCreditLimit(event.target.value)}
              required
            />
          </FormField>
          <FormField label={t("cards.terms_form.grace_days")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={0}
              max={365}
              value={graceDays}
              onChange={(event) => setGraceDays(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.statement_day")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={1}
              max={28}
              value={statementDay}
              onChange={(event) => setStatementDay(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.payment_day")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={1}
              max={28}
              value={paymentDay}
              onChange={(event) => setPaymentDay(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.min_payment_percent")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={minPercent}
              onChange={(event) => setMinPercent(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.min_payment_floor")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={minFloor}
              onChange={(event) => setMinFloor(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.purchase_rate")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={purchaseRate}
              onChange={(event) => setPurchaseRate(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.cash_rate")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={cashRate}
              onChange={(event) => setCashRate(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.terms_form.day_count")}>
            <select
              className="select w-full"
              value={dayCount}
              onChange={(event) => setDayCount(event.target.value)}
            >
              {DAY_COUNTS.map((value) => (
                <option key={value} value={value}>
                  {t(`cards.day_count.${value}`)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("cards.terms_form.rounding")}>
            <select
              className="select w-full"
              value={rounding}
              onChange={(event) => setRounding(event.target.value)}
            >
              {ROUNDINGS.map((value) => (
                <option key={value} value={value}>
                  {t(`cards.rounding.${value}`)}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField label={t("cards.terms_form.payment_priority")}>
          <select
            className="select w-full"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {t(`cards.priority.${value}`)}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label={t("cards.terms_form.note")}>
          <textarea
            className="textarea w-full"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>

        <div className="flex flex-wrap justify-end gap-2">
          {terms && (
            <button
              type="button"
              className="btn btn-ghost text-error"
              onClick={() => void remove()}
            >
              {t("cards.delete_terms")}
            </button>
          )}
          <span className="flex-1" />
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

function StatementModal({
  account,
  statement,
  open,
  onClose,
  onSaved,
}: {
  account: Account;
  statement: CardStatement | null;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const toast = useToast();

  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [openingDebt, setOpeningDebt] = useState("0");
  const [closingDebt, setClosingDebt] = useState("0");
  const [interestCharged, setInterestCharged] = useState("0");
  const [feesCharged, setFeesCharged] = useState("0");
  const [minPayment, setMinPayment] = useState("");
  const [graceDueAmount, setGraceDueAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPeriodStart(statement?.period_start.slice(0, 10) ?? "");
    setPeriodEnd(statement?.period_end.slice(0, 10) ?? today());
    setOpeningDebt(amountText(statement?.opening_debt ?? "0"));
    setClosingDebt(amountText(statement?.closing_debt ?? "0"));
    setInterestCharged(amountText(statement?.interest_charged ?? "0"));
    setFeesCharged(amountText(statement?.fees_charged ?? "0"));
    setMinPayment(amountText(statement?.min_payment));
    setGraceDueAmount(amountText(statement?.grace_due_amount));
    setDueDate(statement?.due_date ? statement.due_date.slice(0, 10) : "");
    setNote(statement?.note ?? "");
  }, [open, statement]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!periodStart || !periodEnd || periodEnd < periodStart) {
      toast.error(t("cards.statement_form.invalid_period"));
      return;
    }

    const body = {
      period_start: periodStart,
      period_end: periodEnd,
      opening_debt: parseAmount(openingDebt) || 0,
      closing_debt: parseAmount(closingDebt) || 0,
      interest_charged: parseAmount(interestCharged) || 0,
      fees_charged: parseAmount(feesCharged) || 0,
      min_payment: minPayment.trim() ? parseAmount(minPayment) : null,
      grace_due_amount: graceDueAmount.trim() ? parseAmount(graceDueAmount) : null,
      due_date: dueDate || null,
      source: statement?.source ?? "manual",
      note: note.trim() ? note.trim() : null,
    };

    setSaving(true);
    try {
      if (statement) {
        await api(`/accounts/${account.id}/card-statements/${statement.id}`, {
          method: "PUT",
          body,
        });
      } else {
        await api(`/accounts/${account.id}/card-statements`, { method: "POST", body });
      }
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
    <Modal
      open={open}
      title={statement ? t("cards.statement_form.title_edit") : t("cards.statement_form.title_new")}
      onClose={onClose}
      size="lg"
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("cards.statement_form.period_start")}>
            <input
              className="input w-full"
              type="date"
              value={periodStart}
              onChange={(event) => setPeriodStart(event.target.value)}
              required
            />
          </FormField>
          <FormField label={t("cards.statement_form.period_end")}>
            <input
              className="input w-full"
              type="date"
              value={periodEnd}
              onChange={(event) => setPeriodEnd(event.target.value)}
              required
            />
          </FormField>
          <FormField label={t("cards.statement_form.opening_debt")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={openingDebt}
              onChange={(event) => setOpeningDebt(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.closing_debt")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={closingDebt}
              onChange={(event) => setClosingDebt(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.interest_charged")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={interestCharged}
              onChange={(event) => setInterestCharged(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.fees_charged")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={feesCharged}
              onChange={(event) => setFeesCharged(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.min_payment")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={minPayment}
              onChange={(event) => setMinPayment(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.grace_due_amount")}>
            <input
              className="input w-full tabular-nums"
              inputMode="decimal"
              value={graceDueAmount}
              onChange={(event) => setGraceDueAmount(event.target.value)}
            />
          </FormField>
          <FormField label={t("cards.statement_form.due_date")}>
            <input
              className="input w-full"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </FormField>
        </div>

        <FormField label={t("cards.statement_form.note")}>
          <textarea
            className="textarea w-full"
            rows={3}
            value={note}
            onChange={(event) => setNote(event.target.value)}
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

export function CardPanel({ account }: { account: Account }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();
  const manage = canManage(account);

  const [terms, setTerms] = useState<CardTerms | null>(null);
  const [statements, setStatements] = useState<CardStatement[]>([]);
  const [debt, setDebt] = useState<CardDebt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);
  const [editingStatement, setEditingStatement] = useState<CardStatement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [termsData, statementsData, debtData] = await Promise.all([
        api<CardTerms | null>(`/accounts/${account.id}/card-terms`),
        api<CardStatement[]>(`/accounts/${account.id}/card-statements`),
        api<CardDebt>(`/accounts/${account.id}/card-debt`),
      ]);
      setTerms(termsData);
      setStatements(statementsData);
      setDebt(debtData);
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [account.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function removeStatement(statement: CardStatement) {
    const confirmed = await confirm({
      description: t("cards.delete_statement_confirm"),
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api(`/accounts/${account.id}/card-statements/${statement.id}`, { method: "DELETE" });
      toast.success(t("common.deleted"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  const nextPayment = debt?.next_payment
    ? t("cards.next_payment_value", {
        amount: formatMoney(
          debt.next_payment.min_payment ?? debt.next_payment.grace_due_amount ?? 0,
          account.currency,
          locale,
        ),
        date: formatDate(debt.next_payment.due_date, locale),
      })
    : "—";

  const availableNumber =
    debt?.available_limit === null || debt?.available_limit === undefined
      ? null
      : Number(debt.available_limit);
  const overLimitAmount =
    availableNumber !== null && availableNumber < 0 ? Math.abs(availableNumber) : null;

  return (
    <section className="flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <CreditCard className="size-5 text-primary" />
        <h2 className="min-w-0 flex-1 font-semibold font-serif text-lg">{t("cards.title")}</h2>
        {manage && (
          <div className="flex gap-1.5">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setTermsOpen(true)}
            >
              <Pencil className="size-3.5" />
              {terms ? t("cards.edit_terms") : t("cards.setup")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingStatement(null);
                setStatementOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              {t("cards.add_statement")}
            </button>
          </div>
        )}
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonRows rows={4} />
      ) : (
        <>
          {!terms ? (
            <div className="flex flex-col items-start gap-2 rounded-field bg-base-200/60 p-4">
              <span className="font-medium">{t("cards.setup_title")}</span>
              <p className="text-base-content/60 text-sm">{t("cards.setup_hint")}</p>
              {manage && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setTermsOpen(true)}
                >
                  {t("cards.setup")}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span>
                  <span className="text-base-content/60">{t("cards.limit")}: </span>
                  {formatMoney(terms.credit_limit, account.currency, locale)}
                </span>
                <span>
                  <span className="text-base-content/60">{t("cards.grace")}: </span>
                  {t("cards.grace_days", { days: terms.grace_days })}
                </span>
                <span>
                  <span className="text-base-content/60">{t("cards.purchase_rate")}: </span>
                  {rateText(terms.purchase_rate_bps, locale)}
                </span>
                <span>
                  <span className="text-base-content/60">{t("cards.cash_rate")}: </span>
                  {rateText(terms.cash_rate_bps, locale)}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Stat
                  label={t("cards.debt")}
                  value={formatMoney(debt?.total_debt ?? 0, account.currency, locale)}
                />
                <Stat
                  label={t("cards.available_limit")}
                  value={
                    availableNumber === null
                      ? "—"
                      : formatMoney(Math.max(0, availableNumber), account.currency, locale)
                  }
                  hint={
                    overLimitAmount !== null
                      ? t("cards.over_limit", {
                          amount: formatMoney(overLimitAmount, account.currency, locale),
                        })
                      : undefined
                  }
                />
                <Stat
                  label={t("cards.pending_holds")}
                  value={formatMoney(debt?.pending_holds ?? 0, account.currency, locale)}
                />
                <Stat
                  label={t("cards.grace_at_risk")}
                  value={formatMoney(debt?.grace_at_risk ?? 0, account.currency, locale)}
                />
                <Stat
                  label={t("cards.accrued_interest")}
                  value={
                    debt?.accrued_interest_estimate === null ||
                    debt?.accrued_interest_estimate === undefined
                      ? "—"
                      : formatMoney(debt.accrued_interest_estimate, account.currency, locale)
                  }
                />
                <Stat label={t("cards.next_payment")} value={nextPayment} />
              </div>

              {debt?.anchor_statement_id === null && (
                <p className="rounded-field bg-base-200/60 px-3 py-2 text-base-content/60 text-xs">
                  {t("cards.no_anchor")}
                </p>
              )}
              <p className="text-base-content/50 text-xs">{t("cards.estimated")}</p>
            </>
          )}

          <div className="flex flex-col gap-2">
            <h3 className="font-medium text-sm">{t("cards.statements")}</h3>
            {statements.length === 0 ? (
              <p className="text-base-content/60 text-sm">{t("cards.empty_statements")}</p>
            ) : (
              <div className="overflow-x-auto rounded-field border border-base-300">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-base-content/60 text-xs uppercase tracking-wide">
                      <th className="px-3 py-2 font-medium">{t("cards.period")}</th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t("cards.closing_debt")}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">{t("cards.min_payment")}</th>
                      <th className="px-3 py-2 font-medium">{t("cards.due_date")}</th>
                      <th className="px-3 py-2 font-medium">{t("cards.status")}</th>
                      {manage && <th className="px-3 py-2" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-300">
                    {statements.map((statement) => {
                      const isAnchor = debt?.anchor_statement_id === statement.id;
                      const reconciliation = isAnchor ? debt?.latest_reconciliation : null;
                      return (
                        <tr key={statement.id}>
                          <td className="whitespace-nowrap px-3 py-2 text-base-content/70">
                            {formatDate(statement.period_start, locale)} —{" "}
                            {formatDate(statement.period_end, locale)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatMoney(statement.closing_debt, account.currency, locale)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {statement.min_payment === null
                              ? "—"
                              : formatMoney(statement.min_payment, account.currency, locale)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2">
                            {statement.due_date ? formatDate(statement.due_date, locale) : "—"}
                          </td>
                          <td className="px-3 py-2">
                            {reconciliation ? (
                              <span
                                className={cn(
                                  "badge badge-sm",
                                  reconciliation.status === "matched"
                                    ? "badge-success"
                                    : reconciliation.status === "rounding"
                                      ? "badge-warning"
                                      : "badge-error",
                                )}
                              >
                                {t(`cards.reconciliation.${reconciliation.status}`)}
                              </span>
                            ) : (
                              <span className="text-base-content/40">—</span>
                            )}
                          </td>
                          {manage && (
                            <td className="px-3 py-2">
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  aria-label={t("common.edit")}
                                  onClick={() => {
                                    setEditingStatement(statement);
                                    setStatementOpen(true);
                                  }}
                                >
                                  <Pencil className="size-3.5" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs text-error"
                                  aria-label={t("common.delete")}
                                  onClick={() => void removeStatement(statement)}
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <TermsModal
        account={account}
        terms={terms}
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        onSaved={(saved) => {
          setTerms(saved);
          void load();
        }}
      />
      <StatementModal
        account={account}
        statement={editingStatement}
        open={statementOpen}
        onClose={() => setStatementOpen(false)}
        onSaved={() => void load()}
      />
    </section>
  );
}
