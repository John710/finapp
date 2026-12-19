"use client";

/**
 * FinApp web — the window that creates and edits an auto-categorization rule.
 *
 * One form for both: it opens empty, filled in with the rule that was clicked, or filled in from a
 * transaction ("create a rule from this row" on the transactions screen). A rule reads left to
 * right — the conditions joined by `and`/`or`, then the actions — and the "check it" box below lets
 * somebody paste a bank description and see whether the rule would match before saving it.
 */

import { Plus, Sparkles, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import {
  ACTION_OPS,
  type ActionOp,
  CONDITION_FIELDS,
  type ConditionField,
  isNumericAction,
  isNumericField,
  operatorsFor,
  type Rule,
  type RuleDraft,
  TRANSACTION_TYPES,
  transactionTypeLabel,
} from "@/components/rules/types";
import type { Account, Category, Tag } from "@/components/transactions/types";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/client";

/** A condition as the form holds it: the value is always text until the rule is sent. */
interface ConditionRow {
  uid: number;
  field: ConditionField;
  op: string;
  value: string;
}

/** An action as the form holds it. */
interface ActionRow {
  uid: number;
  op: ActionOp;
  value: string;
}

interface FormState {
  name: string;
  conditionsOp: "and" | "or";
  conditions: ConditionRow[];
  actions: ActionRow[];
}

/** What `POST /rules/preview` answers: whether the rule matched and what it would do. */
interface PreviewResult {
  matches: boolean;
  result: { category_id: number | null; note: string; tags: number[] };
}

/** A stable key for a row that is added and removed at will (an index key would be a lint error). */
let rowSeq = 0;
function nextUid(): number {
  rowSeq += 1;
  return rowSeq;
}

/** Today as the API wants it: the local day, not UTC. */
function todayValue(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** The default value of a condition row when its field changes. */
function defaultValue(field: ConditionField, accounts: Account[], categories: Category[]): string {
  if (field === "type") return "expense";
  if (field === "category_id") return categories[0] ? String(categories[0].id) : "";
  if (field === "account_id") return accounts[0] ? String(accounts[0].id) : "";
  return "";
}

/** The default value of an action row when its kind changes. */
function defaultActionValue(op: ActionOp, categories: Category[], tags: Tag[]): string {
  if (op === "set_category") return categories[0] ? String(categories[0].id) : "";
  if (op === "add_tag") return tags[0] ? String(tags[0].id) : "";
  return "";
}

function blankForm(categories: Category[], tags: Tag[]): FormState {
  return {
    name: "",
    conditionsOp: "and",
    conditions: [{ uid: nextUid(), field: "note", op: "contains", value: "" }],
    actions: [
      {
        uid: nextUid(),
        op: "set_category",
        value: defaultActionValue("set_category", categories, tags),
      },
    ],
  };
}

/** The form filled in from a rule or from a transaction that asked for one. */
function formOf(draft: RuleDraft): FormState {
  return {
    name: draft.name,
    conditionsOp: draft.conditions_op,
    conditions: draft.conditions.map((condition) => ({
      uid: nextUid(),
      field: condition.field as ConditionField,
      op: condition.op,
      value: String(condition.value),
    })),
    actions: draft.actions.map((action) => ({
      uid: nextUid(),
      op: action.op as ActionOp,
      value: String(action.value),
    })),
  };
}

export function RuleFormModal({
  open,
  rule,
  prefill,
  accounts,
  categories,
  tags,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** The rule being edited, or null when a new one is being written. */
  rule: Rule | null;
  /** A draft a new rule starts from (a transaction row), or null. */
  prefill?: RuleDraft | null;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => blankForm(categories, tags));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sampleNote, setSampleNote] = useState("");
  const [sampleAmount, setSampleAmount] = useState("");
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);

  // The window is reused: it is filled from the rule it is opened for, or left empty.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setPreview(null);
    setSampleNote("");
    setSampleAmount("");
    setForm(rule ? formOf(rule) : prefill ? formOf(prefill) : blankForm(categories, tags));
  }, [open, rule, prefill, categories, tags]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  function updateCondition(index: number, patch: Partial<ConditionRow>) {
    setForm((previous) => ({
      ...previous,
      conditions: previous.conditions.map((row, position) =>
        position === index ? { ...row, ...patch } : row,
      ),
    }));
  }

  function updateAction(index: number, patch: Partial<ActionRow>) {
    setForm((previous) => ({
      ...previous,
      actions: previous.actions.map((row, position) =>
        position === index ? { ...row, ...patch } : row,
      ),
    }));
  }

  function changeField(index: number, field: ConditionField) {
    updateCondition(index, {
      field,
      op: operatorsFor(field)[0],
      value: defaultValue(field, accounts, categories),
    });
  }

  function changeActionOp(index: number, op: ActionOp) {
    updateAction(index, { op, value: defaultActionValue(op, categories, tags) });
  }

  function addCondition() {
    update("conditions", [
      ...form.conditions,
      { uid: nextUid(), field: "note", op: "contains", value: "" },
    ]);
  }

  function addAction() {
    update("actions", [
      ...form.actions,
      {
        uid: nextUid(),
        op: "set_category",
        value: defaultActionValue("set_category", categories, tags),
      },
    ]);
  }

  /** The rule as the API names it: the numeric fields are numbers, the rest stays text. */
  function draft(): RuleDraft {
    return {
      name: form.name.trim(),
      conditions_op: form.conditionsOp,
      conditions: form.conditions.map((row) => ({
        field: row.field,
        op: row.op,
        value: isNumericField(row.field) ? Number(row.value) : row.value,
      })),
      actions: form.actions.map((row) => ({
        op: row.op,
        value: isNumericAction(row.op) ? Number(row.value) : row.value,
      })),
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const payload = draft();
    if (!payload.name) {
      toast.error(t("rules.name_required"));
      return;
    }
    if (payload.conditions.length === 0) {
      toast.error(t("rules.condition_required"));
      return;
    }
    if (payload.actions.length === 0) {
      toast.error(t("rules.action_required"));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (rule) {
        await api(`/rules/${rule.id}`, { method: "PATCH", body: payload });
        toast.success(t("common.saved"));
      } else {
        await api("/rules", { method: "POST", body: payload });
        toast.success(t("common.created"));
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  // The sample transaction carries the two fields a person knows off a bank statement; the rest is
  // filled with what the API requires (an expense today on the first account, uncategorized).
  async function check() {
    if (previewing) return;
    setPreviewing(true);
    try {
      const answer = await api<PreviewResult>("/rules/preview", {
        method: "POST",
        body: {
          rule: draft(),
          transaction: {
            type: "expense",
            amount: Number(sampleAmount.replace(",", ".")) || 0,
            date: todayValue(),
            note: sampleNote,
            account_id: accounts[0]?.id ?? 0,
            category_id: null,
          },
        },
      });
      setPreview(answer);
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setPreviewing(false);
    }
  }

  const categoryName = (id: number) =>
    categories.find((category) => category.id === id)?.name ?? String(id);
  const tagNames = (ids: number[]) =>
    ids.map((id) => tags.find((tag) => tag.id === id)?.name ?? String(id)).join(", ");

  function conditionValueControl(row: ConditionRow, index: number) {
    if (row.field === "type") {
      return (
        <select
          className="select select-sm w-full sm:flex-1"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateCondition(index, { value: event.target.value })}
        >
          {TRANSACTION_TYPES.map((type) => (
            <option key={type} value={type}>
              {transactionTypeLabel(type, t)}
            </option>
          ))}
        </select>
      );
    }
    if (row.field === "category_id") {
      return (
        <select
          className="select select-sm w-full sm:flex-1"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateCondition(index, { value: event.target.value })}
        >
          {categories.map((category) => (
            <option key={category.id} value={String(category.id)}>
              {category.name}
            </option>
          ))}
        </select>
      );
    }
    if (row.field === "account_id") {
      return (
        <select
          className="select select-sm w-full sm:flex-1"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateCondition(index, { value: event.target.value })}
        >
          {accounts.map((account) => (
            <option key={account.id} value={String(account.id)}>
              {account.name}
            </option>
          ))}
        </select>
      );
    }
    if (row.field === "amount") {
      return (
        <input
          className="input input-sm w-full tabular-nums sm:flex-1"
          type="number"
          step="any"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateCondition(index, { value: event.target.value })}
        />
      );
    }
    if (row.field === "date") {
      return (
        <input
          className="input input-sm w-full sm:flex-1"
          type="date"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateCondition(index, { value: event.target.value })}
        />
      );
    }
    return (
      <input
        className="input input-sm w-full sm:flex-1"
        aria-label={t("rules.value")}
        placeholder={t("rules.value_placeholder")}
        value={row.value}
        onChange={(event) => updateCondition(index, { value: event.target.value })}
      />
    );
  }

  function actionValueControl(row: ActionRow, index: number) {
    if (row.op === "set_category") {
      return (
        <select
          className="select select-sm w-full sm:flex-1"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateAction(index, { value: event.target.value })}
        >
          {categories.map((category) => (
            <option key={category.id} value={String(category.id)}>
              {category.name}
            </option>
          ))}
        </select>
      );
    }
    if (row.op === "add_tag") {
      return (
        <select
          className="select select-sm w-full sm:flex-1"
          aria-label={t("rules.value")}
          value={row.value}
          onChange={(event) => updateAction(index, { value: event.target.value })}
        >
          {tags.map((tag) => (
            <option key={tag.id} value={String(tag.id)}>
              {tag.name}
            </option>
          ))}
        </select>
      );
    }
    return (
      <input
        className="input input-sm w-full sm:flex-1"
        aria-label={t("rules.value")}
        value={row.value}
        onChange={(event) => updateAction(index, { value: event.target.value })}
      />
    );
  }

  return (
    <Modal open={open} size="lg" title={rule ? t("common.edit") : t("rules.add")} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <FormField label={t("common.name")}>
          <input
            className="input w-full"
            value={form.name}
            maxLength={100}
            onChange={(event) => update("name", event.target.value)}
            required
          />
        </FormField>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base-content/60 text-sm">{t("rules.conditions")}</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={addCondition}>
              <Plus className="size-3.5" />
              {t("rules.add_condition")}
            </button>
          </div>

          {form.conditions.length > 1 && (
            <FormField label={t("rules.operator")}>
              <select
                className="select select-sm w-full sm:w-40"
                value={form.conditionsOp}
                onChange={(event) => update("conditionsOp", event.target.value as "and" | "or")}
              >
                <option value="and">{t("rules.conditions_op.and")}</option>
                <option value="or">{t("rules.conditions_op.or")}</option>
              </select>
            </FormField>
          )}

          <ul className="flex flex-col gap-2">
            {form.conditions.map((row, index) => (
              <li
                key={row.uid}
                className="flex flex-col gap-2 rounded-field border border-base-300 p-2 sm:flex-row sm:items-center"
              >
                <select
                  className="select select-sm w-full sm:w-32"
                  aria-label={t("rules.field")}
                  value={row.field}
                  onChange={(event) => changeField(index, event.target.value as ConditionField)}
                >
                  {CONDITION_FIELDS.map((field) => (
                    <option key={field} value={field}>
                      {t(`rules.fields.${field}`)}
                    </option>
                  ))}
                </select>
                <select
                  className="select select-sm w-full sm:w-40"
                  aria-label={t("rules.operator")}
                  value={row.op}
                  onChange={(event) => updateCondition(index, { op: event.target.value })}
                >
                  {operatorsFor(row.field).map((op) => (
                    <option key={op} value={op}>
                      {t(`rules.ops.${op}`)}
                    </option>
                  ))}
                </select>
                {conditionValueControl(row, index)}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square text-error"
                  aria-label={t("common.delete")}
                  disabled={form.conditions.length <= 1}
                  onClick={() =>
                    update(
                      "conditions",
                      form.conditions.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-base-content/60 text-sm">{t("rules.actions_title")}</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={addAction}>
              <Plus className="size-3.5" />
              {t("rules.add_action")}
            </button>
          </div>

          <ul className="flex flex-col gap-2">
            {form.actions.map((row, index) => (
              <li
                key={row.uid}
                className="flex flex-col gap-2 rounded-field border border-base-300 p-2 sm:flex-row sm:items-center"
              >
                <select
                  className="select select-sm w-full sm:w-44"
                  aria-label={t("rules.action")}
                  value={row.op}
                  onChange={(event) => changeActionOp(index, event.target.value as ActionOp)}
                >
                  {ACTION_OPS.map((op) => (
                    <option key={op} value={op}>
                      {t(`rules.actions.${op}`)}
                    </option>
                  ))}
                </select>
                {actionValueControl(row, index)}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square text-error"
                  aria-label={t("common.delete")}
                  disabled={form.actions.length <= 1}
                  onClick={() =>
                    update(
                      "actions",
                      form.actions.filter((_, i) => i !== index),
                    )
                  }
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3 rounded-field border border-base-300 bg-base-200/40 p-3">
          <span className="text-base-content/60 text-sm">{t("rules.preview.title")}</span>
          <div className="grid gap-2 sm:grid-cols-2">
            <FormField label={t("rules.preview.note")}>
              <input
                className="input input-sm w-full"
                placeholder={t("rules.value_placeholder")}
                value={sampleNote}
                onChange={(event) => setSampleNote(event.target.value)}
              />
            </FormField>
            <FormField label={t("rules.preview.amount")}>
              <input
                className="input input-sm w-full tabular-nums"
                type="text"
                inputMode="decimal"
                value={sampleAmount}
                onChange={(event) => setSampleAmount(event.target.value)}
              />
            </FormField>
          </div>
          <button
            type="button"
            className="btn btn-sm self-start"
            disabled={previewing}
            onClick={() => void check()}
          >
            <Sparkles className="size-4" />
            {previewing ? t("common.loading") : t("rules.preview.button")}
          </button>

          {preview && (
            <div
              className={cn(
                "rounded-field border p-2 text-sm",
                preview.matches ? "border-success/40 bg-success/10" : "border-base-300",
              )}
            >
              <p className={preview.matches ? "text-success" : "text-base-content/60"}>
                {preview.matches ? t("rules.preview.matches") : t("rules.preview.no_match")}
              </p>
              {preview.matches && (
                <ul className="mt-1 flex flex-col gap-0.5 text-base-content/70 text-xs">
                  {preview.result.category_id !== null && (
                    <li>
                      {t("rules.preview.category", {
                        value: categoryName(preview.result.category_id),
                      })}
                    </li>
                  )}
                  {preview.result.note && (
                    <li>{t("rules.preview.note_result", { value: preview.result.note })}</li>
                  )}
                  {preview.result.tags.length > 0 && (
                    <li>{t("rules.preview.tags", { value: tagNames(preview.result.tags) })}</li>
                  )}
                </ul>
              )}
            </div>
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
