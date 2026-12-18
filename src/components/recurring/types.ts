/**
 * FinApp web — the shapes the recurring screens work with.
 *
 * They mirror what `GET /recurring` answers (the rule row plus the joined account, category and
 * owner names, and the three fields the API derives: `status`, `monthly_equivalent` and the two
 * occurrence dates) and what `GET /recurring/occurrences` projects for a window. A `numeric` column
 * arrives as a string over JSON, so amounts are formatted straight from that string.
 *
 * The calendar row helpers (`isInstallment`, `isIncoming`, `occurrenceKey`) mirror the ones the Vue
 * app kept in `utils/installments.js`: the projection mixes subscriptions and debt installments in
 * one list, and both kinds carry their own id and direction.
 */

import type { Translator } from "@/i18n/client";

export type RecurringType = "income" | "expense";
export type IntervalUnit = "day" | "week" | "month" | "year";
export type RuleStatus = "scheduled" | "due_today" | "overdue" | "paused" | "finished";

/** The four steps a rule can repeat on; the API accepts nothing else. */
export const INTERVAL_UNITS: IntervalUnit[] = ["day", "week", "month", "year"];

/** The statuses a rule can be in, for the filter select. */
export const RULE_STATUSES: RuleStatus[] = [
  "scheduled",
  "due_today",
  "overdue",
  "paused",
  "finished",
];

/** A recurring rule as `GET /recurring` returns it. */
export interface RecurringRule {
  id: number;
  user_id: number;
  account_id: number;
  category_id: number | null;
  amount: string | number;
  currency: string;
  type: RecurringType;
  /** The legacy column, kept in step with the interval by the API. */
  frequency: string;
  interval_unit: IntervalUnit;
  interval_value: number;
  billing_anchor_day: number | null;
  start_date: string | null;
  next_date: string;
  end_date: string | null;
  cancellation_date: string | null;
  auto_renew: boolean;
  payment_limit: number | null;
  occurrences_paid: number;
  last_run_date: string | null;
  notify_days_before: number;
  note: string | null;
  is_active: boolean;
  account_name?: string | null;
  category_name?: string | null;
  owner_login?: string | null;
  is_owner?: boolean;
  is_shared?: boolean;
  /** Derived by the API: what the rule is doing today. */
  status: RuleStatus;
  /** The rule's amount spread over a month, in the rule's own currency. */
  monthly_equivalent: string;
  /** The occurrence pay/skip/run-now act on (overdue rules point backwards from today). */
  due_date: string | null;
  /** The next occurrence looking forwards from today. */
  next_occurrence: string | null;
}

/**
 * One row of a projection. A subscription carries `rule_id`, a debt installment carries
 * `installment_id` and `debt_id`; both carry the day, the amount and whether they are paid.
 */
export interface Occurrence {
  kind: "subscription" | "debt_installment";
  rule_id?: number;
  installment_id?: number;
  debt_id?: number;
  user_id?: number;
  name: string;
  date: string;
  amount: string | number;
  currency: string;
  type?: RecurringType;
  debt_type?: "lend" | "borrow";
  account_name?: string | null;
  category_name?: string | null;
  paid: boolean;
  skipped: boolean;
  is_active?: boolean;
  is_owner?: boolean;
  can_edit?: boolean;
}

/** The projection window and the rows inside it. */
export interface OccurrenceWindow {
  from: string;
  to: string;
  occurrences: Occurrence[];
}

/** Today as a date input wants it: the local day, not UTC. */
export function todayValue(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** A day shifted by `days`, kept as a `YYYY-MM-DD` string so no timezone can move it. */
export function addDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00`);
  shifted.setDate(shifted.getDate() + days);
  return shifted.toLocaleDateString("sv-SE");
}

/** The weekday of a day, 0 for Sunday, without ever leaving the local calendar. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00`).getDay();
}

const SINGLE_WORD: Record<IntervalUnit, string> = {
  day: "daily",
  week: "weekly",
  month: "monthly",
  year: "yearly",
};

/** One sentence for a schedule: the bare adverb for a step of one, "every N months" otherwise. */
export function scheduleLabel(t: Translator, rule: RecurringRule): string {
  const unit: IntervalUnit = rule.interval_unit ?? "month";
  const value = Number(rule.interval_value) || 1;
  if (value === 1) return t(`recurring.frequencies.${SINGLE_WORD[unit] ?? "monthly"}`);
  return t(`recurring.interval.every.${unit}`, { count: value });
}

/** What a rule is called: its own note, or the direction of its money. */
export function ruleTitle(rule: RecurringRule, t: Translator): string {
  return rule.note || t(rule.type === "income" ? "recurring.income" : "recurring.expense");
}

/** A calendar row without a kind is a subscription occurrence. */
export function isInstallment(row: Occurrence): boolean {
  return row.kind === "debt_installment";
}

/** Money comes in for an income subscription and for a debt somebody owes the reader. */
export function isIncoming(row: Occurrence): boolean {
  return isInstallment(row) ? row.debt_type === "lend" : row.type === "income";
}

/** A stable key for a calendar chip: the two kinds of rows number separately. */
export function occurrenceKey(row: Occurrence): string {
  const id = isInstallment(row) ? `i${row.installment_id}` : `r${row.rule_id}`;
  return `${id}-${row.date}`;
}

/** Whether the reader may pay, skip or undo this calendar row (the API sends `can_edit`). */
export function canEditRow(row: Occurrence): boolean {
  if (typeof row.can_edit === "boolean") return row.can_edit;
  if (typeof row.is_owner === "boolean") return row.is_owner;
  return false;
}

/** The statuses an occurrence can be in, as the chip colours read them. */
export type OccurrenceStatus = "paid" | "skipped" | "overdue" | "due_today" | "upcoming";

/** Which of the five chip colours a row gets; the legend lists the same five. */
export function occurrenceStatus(row: Occurrence, today: string): OccurrenceStatus {
  if (row.paid) return "paid";
  if (row.skipped) return "skipped";
  if (row.date < today) return "overdue";
  if (row.date === today) return "due_today";
  return "upcoming";
}
