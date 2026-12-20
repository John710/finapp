"use client";

/**
 * FinApp web — the loan block of one debt.
 *
 * The contract terms (rate, term, dates, payment type) are the source: the
 * schedule is calculated from them and shown as a projection first. Saving the
 * schedule stores it, so later screens read the same dated rows. Terms and the
 * schedule are edited here, in one window with the debt.
 */

import { Calculator, Landmark, Save } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonRows } from "@/components/skeleton";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";

export interface LoanTerms {
  id: number;
  debt_id: number;
  annual_rate_bps: number;
  term_months: number;
  payment_type: string;
  start_date: string;
  first_payment_date: string;
  contract_payment: string | null;
  day_count: string;
  rounding: string;
  note: string | null;
}

export interface LoanScheduleRow {
  position: number;
  due_date: string;
  amount: string;
  principal_part: string;
  interest_part: string;
  balance_after: string;
}

export interface LoanSchedule {
  source: "stored" | "projection";
  applied?: boolean;
  rows: LoanScheduleRow[];
  total_payments: string;
  total_principal: string;
  total_interest: string;
}

/** The debt the block belongs to; only what the window shows is needed. */
interface LoanDebt {
  id: number;
  name: string;
  amount: string | number;
  currency: string;
}

const PAYMENT_TYPES = ["annuity", "differentiated"] as const;
const DAY_COUNTS = ["actual365", "actualActual"] as const;
const ROUNDINGS = ["half_up", "down", "up"] as const;

/** "1 234,56" and "1234.56" both mean the same amount to somebody typing it. */
function parseAmount(value: string): number {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

/** The amount as the form shows it: no trailing zeros, never in scientific notation. */
function amountText(value: string | number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "";
  return amount.toFixed(12).replace(/\.?0+$/, "");
}

/** Today as the date input wants it: the local day, not UTC. */
function today(): string {
  return new Date().toLocaleDateString("sv-SE");
}

export function LoanPanel({
  debt,
  readOnly,
  onClose,
}: {
  debt: LoanDebt;
  readOnly: boolean;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const confirm = useConfirm();

  const [terms, setTerms] = useState<LoanTerms | null>(null);
  const [schedule, setSchedule] = useState<LoanSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [rate, setRate] = useState("0");
  const [termMonths, setTermMonths] = useState("12");
  const [paymentType, setPaymentType] = useState<string>("annuity");
  const [startDate, setStartDate] = useState(today());
  const [firstPaymentDate, setFirstPaymentDate] = useState(today());
  const [contractPayment, setContractPayment] = useState("");
  const [dayCount, setDayCount] = useState<string>("actual365");
  const [rounding, setRounding] = useState<string>("half_up");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const termsData = await api<LoanTerms | null>(`/debts/${debt.id}/loan-terms`);
      setTerms(termsData);
      if (termsData) {
        setSchedule(await api<LoanSchedule>(`/debts/${debt.id}/loan-schedule`));
      } else {
        setSchedule(null);
      }
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [debt.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // The form mirrors the stored terms (or sensible defaults for a new loan).
  useEffect(() => {
    setRate(terms ? amountText(terms.annual_rate_bps / 100) : "0");
    setTermMonths(terms ? String(terms.term_months) : "12");
    setPaymentType(terms?.payment_type ?? "annuity");
    setStartDate(terms?.start_date?.slice(0, 10) ?? today());
    setFirstPaymentDate(terms?.first_payment_date?.slice(0, 10) ?? today());
    setContractPayment(terms?.contract_payment ? amountText(terms.contract_payment) : "");
    setDayCount(terms?.day_count ?? "actual365");
    setRounding(terms?.rounding ?? "half_up");
    setNote(terms?.note ?? "");
  }, [terms]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const rateValue = parseAmount(rate);
    if (!Number.isFinite(rateValue) || rateValue < 0 || rateValue > 1000) {
      toast.error(t("loans.invalid_rate"));
      return;
    }
    const months = Number(termMonths);
    if (!Number.isInteger(months) || months < 1 || months > 600) {
      toast.error(t("loans.invalid_term"));
      return;
    }
    if (!startDate || !firstPaymentDate || firstPaymentDate < startDate) {
      toast.error(t("loans.invalid_dates"));
      return;
    }
    const paymentValue = contractPayment.trim() ? parseAmount(contractPayment) : null;
    if (paymentValue !== null && (!Number.isFinite(paymentValue) || paymentValue <= 0)) {
      toast.error(t("loans.invalid_payment"));
      return;
    }

    const body = {
      annual_rate_bps: Math.round(rateValue * 100),
      term_months: months,
      payment_type: paymentType,
      start_date: startDate,
      first_payment_date: firstPaymentDate,
      contract_payment: paymentValue,
      day_count: dayCount,
      rounding,
      note: note.trim() ? note.trim() : null,
    };

    setSaving(true);
    try {
      await api(`/debts/${debt.id}/loan-terms`, { method: "PUT", body });
      toast.success(t("loans.terms_saved"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  async function removeTerms() {
    const confirmed = await confirm({ description: t("loans.delete_terms_confirm"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/debts/${debt.id}/loan-terms`, { method: "DELETE" });
      setTerms(null);
      setSchedule(null);
      toast.success(t("loans.terms_deleted"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function calculate(apply: boolean) {
    if (applying) return;
    setApplying(true);
    try {
      const result = await api<LoanSchedule>(`/debts/${debt.id}/loan-schedule`, {
        method: "POST",
        body: { apply },
      });
      setSchedule(result);
      if (apply) toast.success(t("loans.applied_toast"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setApplying(false);
    }
  }

  return (
    <Modal open title={t("loans.title")} onClose={onClose} size="lg">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="min-w-0 truncate font-medium">{debt.name}</span>
          <span className="font-semibold tabular-nums">
            {formatMoney(debt.amount, debt.currency, locale)}
          </span>
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        {loading ? (
          <SkeletonRows rows={5} />
        ) : (
          <>
            <form onSubmit={submit} className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Landmark className="size-4 text-primary" />
                <h3 className="font-medium text-sm">{t("loans.terms")}</h3>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t("loans.rate")}>
                  <input
                    className="input w-full tabular-nums"
                    type="text"
                    inputMode="decimal"
                    value={rate}
                    onChange={(event) => setRate(event.target.value)}
                    disabled={readOnly}
                    required
                  />
                </FormField>
                <FormField label={t("loans.term_months")}>
                  <input
                    className="input w-full tabular-nums"
                    type="number"
                    min={1}
                    max={600}
                    value={termMonths}
                    onChange={(event) => setTermMonths(event.target.value)}
                    disabled={readOnly}
                    required
                  />
                </FormField>
                <FormField label={t("loans.payment_type")}>
                  <select
                    className="select w-full"
                    value={paymentType}
                    onChange={(event) => setPaymentType(event.target.value)}
                    disabled={readOnly}
                  >
                    {PAYMENT_TYPES.map((value) => (
                      <option key={value} value={value}>
                        {t(`loans.payment_${value}`)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label={t("loans.contract_payment")}>
                  <input
                    className="input w-full tabular-nums"
                    type="text"
                    inputMode="decimal"
                    value={contractPayment}
                    onChange={(event) => setContractPayment(event.target.value)}
                    disabled={readOnly}
                  />
                </FormField>
                <FormField label={t("loans.start_date")}>
                  <input
                    className="input w-full"
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    disabled={readOnly}
                    required
                  />
                </FormField>
                <FormField label={t("loans.first_payment_date")}>
                  <input
                    className="input w-full"
                    type="date"
                    value={firstPaymentDate}
                    onChange={(event) => setFirstPaymentDate(event.target.value)}
                    disabled={readOnly}
                    required
                  />
                </FormField>
                <FormField label={t("loans.day_count")}>
                  <select
                    className="select w-full"
                    value={dayCount}
                    onChange={(event) => setDayCount(event.target.value)}
                    disabled={readOnly}
                  >
                    {DAY_COUNTS.map((value) => (
                      <option key={value} value={value}>
                        {t(`loans.day_count_${value}`)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label={t("loans.rounding")}>
                  <select
                    className="select w-full"
                    value={rounding}
                    onChange={(event) => setRounding(event.target.value)}
                    disabled={readOnly}
                  >
                    {ROUNDINGS.map((value) => (
                      <option key={value} value={value}>
                        {t(`loans.rounding_${value}`)}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              <p className="text-base-content/60 text-xs">{t("loans.contract_payment_hint")}</p>

              <FormField label={t("loans.note")}>
                <textarea
                  className="textarea w-full"
                  rows={2}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={readOnly}
                />
              </FormField>

              {!readOnly && (
                <div className="flex flex-wrap justify-end gap-2">
                  {terms && (
                    <button
                      type="button"
                      className="btn btn-ghost text-error"
                      onClick={() => void removeTerms()}
                    >
                      {t("loans.delete_terms")}
                    </button>
                  )}
                  <span className="flex-1" />
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? t("common.loading") : t("loans.save_terms")}
                  </button>
                </div>
              )}
            </form>

            <section className="flex flex-col gap-3 border-base-300 border-t pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Calculator className="size-4 text-primary" />
                <h3 className="font-medium text-sm">{t("loans.schedule")}</h3>
                {schedule && (
                  <span
                    className={
                      schedule.source === "stored"
                        ? "badge badge-success badge-sm"
                        : "badge badge-warning badge-sm"
                    }
                  >
                    {t(schedule.source === "stored" ? "loans.stored" : "loans.projection")}
                  </span>
                )}
              </div>

              {!terms ? (
                <p className="text-base-content/60 text-sm">{t("loans.empty_schedule")}</p>
              ) : !schedule ? (
                <p className="text-base-content/60 text-sm">{t("loans.no_schedule")}</p>
              ) : (
                <>
                  {schedule.source === "projection" && (
                    <p className="rounded-field bg-base-200/60 px-3 py-2 text-base-content/60 text-xs">
                      {t("loans.projection_hint")}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                    <span>
                      <span className="text-base-content/60">{t("loans.total_payments")}: </span>
                      <span className="font-medium tabular-nums">
                        {formatMoney(schedule.total_payments, debt.currency, locale)}
                      </span>
                    </span>
                    <span>
                      <span className="text-base-content/60">{t("loans.total_interest")}: </span>
                      <span className="font-medium tabular-nums">
                        {formatMoney(schedule.total_interest, debt.currency, locale)}
                      </span>
                    </span>
                  </div>

                  <div className="max-h-80 overflow-auto rounded-field border border-base-300">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-base-100">
                        <tr className="text-left text-base-content/60 text-xs uppercase tracking-wide">
                          <th className="px-3 py-2 font-medium">#</th>
                          <th className="px-3 py-2 font-medium">{t("loans.due_date")}</th>
                          <th className="px-3 py-2 text-right font-medium">{t("loans.amount")}</th>
                          <th className="px-3 py-2 text-right font-medium">
                            {t("loans.principal")}
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            {t("loans.interest")}
                          </th>
                          <th className="px-3 py-2 text-right font-medium">{t("loans.balance")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-base-300">
                        {schedule.rows.map((row) => (
                          <tr key={row.position}>
                            <td className="px-3 py-2 text-base-content/60 tabular-nums">
                              {row.position}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2">
                              {formatDate(row.due_date, locale)}
                            </td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums">
                              {formatMoney(row.amount, debt.currency, locale)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatMoney(row.principal_part, debt.currency, locale)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatMoney(row.interest_part, debt.currency, locale)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {formatMoney(row.balance_after, debt.currency, locale)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={applying}
                        onClick={() => void calculate(false)}
                      >
                        <Calculator className="size-3.5" />
                        {t("loans.recalculate")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={applying}
                        onClick={() => void calculate(true)}
                      >
                        <Save className="size-3.5" />
                        {t("loans.apply")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
