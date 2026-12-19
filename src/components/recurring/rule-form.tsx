"use client";

/**
 * FinApp web — the window that creates and edits a recurring rule.
 *
 * One form for both: it opens empty, or filled in with the rule that was clicked. Creating sends
 * every field; editing sends only the ones that actually changed, so an amount edit cannot push a
 * stale schedule (the API re-derives `next_date` from whatever schedule fields it receives).
 *
 * A rule is booked in the currency of its account, so the account decides the currency and the
 * field only shows it. The anchor day — the day of the month a charge lands on — follows the start
 * date until somebody types one of their own.
 */

import { type FormEvent, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import {
  INTERVAL_UNITS,
  type IntervalUnit,
  type RecurringRule,
  type RecurringType,
  todayValue,
} from "@/components/recurring/types";
import type { Account, Category } from "@/components/transactions/types";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/client";

/** The columns an edit may touch; a key outside this list is never sent. */
const EDITABLE = [
  "type",
  "amount",
  "account_id",
  "category_id",
  "note",
  "interval_unit",
  "interval_value",
  "billing_anchor_day",
  "start_date",
  "end_date",
  "auto_renew",
  "payment_limit",
  "notify_days_before",
] as const;

type EditableKey = (typeof EDITABLE)[number];

interface FormState {
  type: RecurringType;
  amount: string;
  accountId: string;
  categoryId: string;
  intervalUnit: IntervalUnit;
  intervalValue: string;
  anchorDay: string;
  startDate: string;
  endDate: string;
  paymentLimit: string;
  notifyDays: string;
  autoRenew: boolean;
  note: string;
}

/** "1 234,56" and "1234.56" both mean the same thing to somebody typing an amount. */
function numeric(value: string): number | null {
  const text = value.trim().replace(/\s/g, "").replace(",", ".");
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

/** The API's decimal string as the form shows it: never in scientific notation. */
function amountText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return number.toFixed(12).replace(/\.?0+$/, "");
}

function blankForm(accounts: Account[]): FormState {
  const start = todayValue();
  return {
    type: "expense",
    amount: "",
    accountId: accounts[0] ? String(accounts[0].id) : "",
    categoryId: "",
    intervalUnit: "month",
    intervalValue: "1",
    anchorDay: String(Number(start.slice(8, 10))),
    startDate: start,
    endDate: "",
    paymentLimit: "",
    notifyDays: "0",
    autoRenew: true,
    note: "",
  };
}

function formOf(rule: RecurringRule): FormState {
  return {
    type: rule.type,
    amount: amountText(rule.amount),
    accountId: String(rule.account_id),
    categoryId: rule.category_id === null ? "" : String(rule.category_id),
    intervalUnit: rule.interval_unit ?? "month",
    intervalValue: String(rule.interval_value ?? 1),
    anchorDay: rule.billing_anchor_day === null ? "" : String(rule.billing_anchor_day),
    startDate: rule.start_date ?? "",
    endDate: rule.end_date ?? "",
    paymentLimit: rule.payment_limit === null ? "" : String(rule.payment_limit),
    notifyDays: String(rule.notify_days_before ?? 0),
    autoRenew: rule.auto_renew !== false,
    note: rule.note ?? "",
  };
}

/** A field of the form, as the API names it — null where the column is nullable. */
type FieldValue = string | number | boolean | null;

/** What the form holds, as the API names it. */
function currentValues(form: FormState): Record<EditableKey, FieldValue> {
  const anchor = form.intervalUnit === "day" || form.intervalUnit === "week" ? "" : form.anchorDay;
  return {
    type: form.type,
    amount: numeric(form.amount),
    account_id: form.accountId ? Number(form.accountId) : null,
    category_id: form.categoryId ? Number(form.categoryId) : null,
    note: form.note.trim() || null,
    interval_unit: form.intervalUnit,
    interval_value: numeric(form.intervalValue) ?? 1,
    billing_anchor_day: numeric(anchor),
    start_date: form.startDate || null,
    end_date: form.endDate || null,
    auto_renew: form.autoRenew,
    payment_limit: numeric(form.paymentLimit),
    notify_days_before: numeric(form.notifyDays) ?? 0,
  };
}

/** The same fields read off the rule that is being edited. */
function originalValues(rule: RecurringRule): Record<EditableKey, FieldValue> {
  return {
    type: rule.type,
    amount: Number(rule.amount),
    account_id: rule.account_id,
    category_id: rule.category_id,
    note: rule.note ?? null,
    interval_unit: rule.interval_unit ?? "month",
    interval_value: Number(rule.interval_value ?? 1),
    billing_anchor_day: rule.billing_anchor_day,
    start_date: rule.start_date ?? null,
    end_date: rule.end_date ?? null,
    auto_renew: rule.auto_renew !== false,
    payment_limit: rule.payment_limit,
    notify_days_before: Number(rule.notify_days_before ?? 0),
  };
}

function sameValue(a: FieldValue, b: FieldValue): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a) === String(b);
}

/** Only the fields that differ from the rule on screen. */
function changedFields(form: FormState, rule: RecurringRule): Record<string, unknown> {
  const current = currentValues(form);
  const original = originalValues(rule);
  const payload: Record<string, unknown> = {};
  for (const key of EDITABLE) {
    if (!sameValue(current[key], original[key])) payload[key] = current[key];
  }
  return payload;
}

export function RuleForm({
  open,
  rule,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The rule being edited, or null when a new one is being written. */
  rule: RecurringRule | null;
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => blankForm(accounts));
  const [saving, setSaving] = useState(false);
  // A typed anchor day outlives a start-date change; a derived one follows it.
  const [anchorTouched, setAnchorTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAnchorTouched(rule ? rule.billing_anchor_day !== null : false);
    setForm(rule ? formOf(rule) : blankForm(accounts));
  }, [open, rule, accounts]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function onStartDate(value: string) {
    setForm((previous) => {
      // The start date carries the anchor day until somebody types one of their own.
      const day = value.slice(8, 10);
      const anchor = anchorTouched || !day ? previous.anchorDay : String(Number(day));
      return { ...previous, startDate: value, anchorDay: anchor };
    });
  }

  function onUnit(unit: IntervalUnit) {
    setForm((previous) => {
      // An anchor day only means something to a monthly or a yearly step.
      const timed = unit === "day" || unit === "week";
      const anchor = timed ? "" : previous.anchorDay || previous.startDate.slice(8, 10);
      return { ...previous, intervalUnit: unit, anchorDay: anchor };
    });
  }

  const account = accounts.find((item) => String(item.id) === form.accountId);
  const currency = account?.currency ?? "";
  const visibleCategories = categories.filter((category) => category.type === form.type);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const amount = numeric(form.amount);
    if (amount === null || amount <= 0) {
      toast.error(t("transactions.invalid_amount"));
      return;
    }
    if (!form.accountId) {
      toast.error(t("errors.unexpected"));
      return;
    }

    setSaving(true);
    try {
      if (rule) {
        const payload = changedFields(form, rule);
        // Nothing changed: the window just closes, without a request the API would refuse.
        if (Object.keys(payload).length > 0) {
          await api(`/recurring/${rule.id}`, { method: "PATCH", body: payload });
        }
        toast.success(t("common.saved"));
      } else {
        await api("/recurring", { method: "POST", body: currentValues(form) });
        toast.success(t("common.created"));
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={rule ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-base-content/60 text-sm">{t("common.type")}</legend>
          <div className="flex gap-1 rounded-field bg-base-200 p-1">
            {(["expense", "income"] as RecurringType[]).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={form.type === type}
                onClick={() => update("type", type)}
                className={cn(
                  "flex-1 rounded-selector py-1.5 text-sm transition-colors",
                  form.type === type ? "bg-base-100 font-medium shadow-sm" : "text-base-content/60",
                )}
              >
                {t(`categories.types.${type}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("recurring.amount")}</span>
            <label className="input w-full">
              <span className="text-base-content/60 text-xs">{currency || "—"}</span>
              <input
                className="grow tabular-nums"
                type="text"
                inputMode="decimal"
                aria-label={t("recurring.amount")}
                value={form.amount}
                onChange={(event) => update("amount", event.target.value)}
                required
              />
            </label>
          </div>

          <FormField label={t("common.currency")}>
            <span className="flex h-9 items-center rounded-field border border-base-300 bg-base-200 px-3 text-sm">
              {currency || "—"}
            </span>
            <span className="text-base-content/50 text-xs">
              {t("recurring.currency_from_account")}
            </span>
          </FormField>

          <FormField label={t("accounts.title")}>
            <select
              className="select w-full"
              value={form.accountId}
              onChange={(event) => update("accountId", event.target.value)}
              required
            >
              {accounts.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label={t("categories.title")}>
            <select
              className="select w-full"
              value={form.categoryId}
              onChange={(event) => update("categoryId", event.target.value)}
            >
              <option value="">{t("categories.uncategorized")}</option>
              {visibleCategories.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <h3 className="border-base-300 border-t pt-3 font-serif text-base font-semibold">
          {t("recurring.schedule")}
        </h3>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("recurring.interval.label")}>
            <span className="flex gap-2">
              <input
                className="input w-20 tabular-nums"
                type="number"
                min={1}
                max={100}
                aria-label={t("recurring.interval.label")}
                value={form.intervalValue}
                onChange={(event) => update("intervalValue", event.target.value)}
                required
              />
              <select
                className="select flex-1"
                aria-label={t("recurring.interval.label")}
                value={form.intervalUnit}
                onChange={(event) => onUnit(event.target.value as IntervalUnit)}
              >
                {INTERVAL_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {t(`recurring.interval.units.${unit}`)}
                  </option>
                ))}
              </select>
            </span>
          </FormField>

          <FormField label={t("recurring.interval.anchor_day")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={1}
              max={31}
              disabled={form.intervalUnit === "day" || form.intervalUnit === "week"}
              value={form.anchorDay}
              onChange={(event) => {
                setAnchorTouched(true);
                update("anchorDay", event.target.value);
              }}
            />
            <span className="text-base-content/50 text-xs">
              {t("recurring.interval.anchor_hint")}
            </span>
          </FormField>

          <FormField label={t("recurring.fields.start_date")}>
            <input
              className="input w-full"
              type="date"
              value={form.startDate}
              onChange={(event) => onStartDate(event.target.value)}
              required
            />
          </FormField>

          <FormField label={t("recurring.fields.end_date")}>
            <input
              className="input w-full"
              type="date"
              value={form.endDate}
              onChange={(event) => update("endDate", event.target.value)}
            />
          </FormField>

          <FormField label={t("recurring.fields.payment_limit")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={1}
              placeholder={t("recurring.fields.unlimited")}
              value={form.paymentLimit}
              onChange={(event) => update("paymentLimit", event.target.value)}
            />
          </FormField>

          <FormField label={t("recurring.fields.notify_days_before")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={0}
              max={90}
              value={form.notifyDays}
              onChange={(event) => update("notifyDays", event.target.value)}
            />
          </FormField>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            className="checkbox checkbox-sm"
            type="checkbox"
            checked={form.autoRenew}
            onChange={(event) => update("autoRenew", event.target.checked)}
          />
          {t("recurring.fields.auto_renew")}
        </label>

        <FormField label={t("transactions.note")}>
          <input
            className="input w-full"
            value={form.note}
            maxLength={1000}
            onChange={(event) => update("note", event.target.value)}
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
