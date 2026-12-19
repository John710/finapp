/**
 * FinApp web — the shapes of the auto-categorization rules.
 *
 * A rule is a small program: a list of conditions over an imported transaction (the bank's
 * description, the amount, the account) joined by `and`/`or`, and the actions to run when it
 * matches. The API (`/rules`) answers with these; a rule of a pack carries the same shape without
 * an id, and the value of its `set_category` action is a category name rather than an id, which the
 * helpers below accept as readily as a number.
 */

import type { Account, Category, Tag } from "@/components/transactions/types";
import type { Translator } from "@/i18n/client";

/** One condition of a rule, as the API names it. */
export interface RuleCondition {
  field: string;
  op: string;
  value: string | number;
}

/** One action of a rule, as the API names it. */
export interface RuleAction {
  op: string;
  value: string | number;
}

/** A rule as `GET /rules` returns it. */
export interface Rule {
  id: number;
  name: string;
  conditions_op: "and" | "or";
  conditions: RuleCondition[];
  actions: RuleAction[];
  /** Lower runs first. */
  priority: number;
  is_active: boolean;
  created_at: string;
}

/** A rule as it is written in the form and sent to the API (or read from a pack). */
export interface RuleDraft {
  name: string;
  conditions_op: "and" | "or";
  conditions: RuleCondition[];
  actions: RuleAction[];
}

/** A rule of a pack: the same shape, without an id. */
export type PackRule = RuleDraft;

/** A rule pack as `GET /rules/packs` answers it; the name and the description are translated. */
export interface RulePack {
  key: string;
  name: string;
  description: string;
  rules: number;
  installed: boolean;
}

/** The fields a condition can test. */
export const CONDITION_FIELDS = [
  "note",
  "amount",
  "date",
  "type",
  "account_id",
  "category_id",
] as const;

export type ConditionField = (typeof CONDITION_FIELDS)[number];

/** The actions a rule can run. */
export const ACTION_OPS = ["set_category", "set_note", "append_note", "add_tag"] as const;

export type ActionOp = (typeof ACTION_OPS)[number];

/** The fields whose value is a number, so only the numeric operators are offered for them. */
const NUMERIC_FIELDS: ConditionField[] = ["amount", "account_id", "category_id"];

export const TEXT_OPERATORS = [
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "equals",
  "not_equals",
  "regex",
] as const;

export const NUMERIC_OPERATORS = ["equals", "not_equals", "gt", "gte", "lt", "lte"] as const;

export const TYPE_OPERATORS = ["equals", "not_equals"] as const;

/** The three kinds of transaction a `type` condition can name. */
export const TRANSACTION_TYPES = ["expense", "income", "transfer"] as const;

export function isNumericField(field: ConditionField): boolean {
  return NUMERIC_FIELDS.includes(field);
}

/** The operators a field offers: numeric for a number, equality for a type, text otherwise. */
export function operatorsFor(field: ConditionField): readonly string[] {
  if (isNumericField(field)) return NUMERIC_OPERATORS;
  if (field === "type") return TYPE_OPERATORS;
  return TEXT_OPERATORS;
}

/** `set_category` and `add_tag` carry an id; the two note actions carry text. */
export function isNumericAction(op: ActionOp): boolean {
  return op === "set_category" || op === "add_tag";
}

/** The label of a transaction type, for a `type` condition and the preview. */
export function transactionTypeLabel(value: string | number, t: Translator): string {
  if (value === "income") return t("categories.types.income");
  if (value === "expense") return t("categories.types.expense");
  return t("transactions.types.transfer");
}

/** The reference lists the summary reads names out of. */
export interface RuleLookups {
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
}

/** The name behind an id, or the value itself when it is already a name (a pack rule). */
function nameOf(list: Array<{ id: number; name: string }>, value: string | number): string {
  const found = list.find((item) => item.id === Number(value));
  return found ? found.name : String(value);
}

function conditionValue(condition: RuleCondition, t: Translator, lookups: RuleLookups): string {
  if (condition.field === "type") return transactionTypeLabel(condition.value, t);
  if (condition.field === "account_id") return nameOf(lookups.accounts, condition.value);
  if (condition.field === "category_id") return nameOf(lookups.categories, condition.value);
  return String(condition.value);
}

function actionValue(action: RuleAction, lookups: RuleLookups): string {
  if (action.op === "set_category") return nameOf(lookups.categories, action.value);
  if (action.op === "add_tag") return nameOf(lookups.tags, action.value);
  return String(action.value);
}

function actionLabel(action: RuleAction, t: Translator, lookups: RuleLookups): string {
  const value = actionValue(action, lookups);
  if (action.op === "set_category") return t("rules.summary_category", { value });
  if (action.op === "add_tag") return t("rules.summary_tag", { value });
  if (action.op === "append_note") return t("rules.summary_append", { value });
  return t("rules.summary_note", { value });
}

/** "Если Заметка содержит ПЯТЁРОЧКА → категория Продукты" — what a rule does, in one line. */
export function ruleSummary(rule: RuleDraft, t: Translator, lookups: RuleLookups): string {
  const join = t(rule.conditions_op === "or" ? "rules.summary_or" : "rules.summary_and");
  const conditions = rule.conditions
    .map(
      (condition) =>
        `${t(`rules.fields.${condition.field}`)} ${t(`rules.ops.${condition.op}`)} ` +
        conditionValue(condition, t, lookups),
    )
    .join(` ${join} `);
  const actions = rule.actions.map((action) => actionLabel(action, t, lookups));
  const actionText = actions.length > 0 ? actions.join(", ") : t("rules.summary_none");
  return `${t("rules.summary_if")} ${conditions} → ${actionText}`;
}
