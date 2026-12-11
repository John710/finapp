/**
 * FinApp — validation of an auto-categorization rule from a request body.
 * Ported from the former rules route; the accepted shapes and error keys
 * are unchanged.
 */
import { errorBody } from "../i18n-server.ts";
import { compilePattern, RULE_ACTIONS, RULE_FIELDS, RULE_OPS } from "./rule-engine.ts";

export const MAX_RULES = 200;
const MAX_CONDITIONS = 12;
const MAX_ACTIONS = 12;
const NUMERIC_FIELDS = ["amount", "account_id", "category_id"];
const TEXT_ONLY_OPS = ["contains", "not_contains", "starts_with", "ends_with", "regex"];
const NOTE_OPS = ["set_note", "append_note"];
const ID_OPS = ["set_category", "add_tag"];
const MAX_NOTE = 1000;

export interface ValidatedRule {
  name?: string;
  conditions_op?: string;
  conditions?: { field: string; op: string; value: unknown }[];
  actions?: { op: string; value: unknown }[];
  priority?: number;
  is_active?: boolean;
}

function asInt(value: unknown): number | null {
  const parsed = typeof value === "string" ? Number(value) : value;
  return Number.isInteger(parsed) ? (parsed as number) : null;
}

/**
 * One rule from the request body, or an error body to answer with.
 *
 * `partial` is for PATCH: only the fields that arrived are checked. A
 * preview sends a rule that has no name yet, so `name` is optional there too.
 */
export function validateRule(
  body: Record<string, unknown> | null | undefined,
  lang: string,
  { partial = false, requireName = true }: { partial?: boolean; requireName?: boolean } = {},
): { rule: ValidatedRule } | { error: { error: string; message: string } } {
  if (!body || typeof body !== "object") {
    return { error: errorBody("errors.bad_request", {}, lang) };
  }
  const out: ValidatedRule = {};

  if (body.name !== undefined || (!partial && requireName)) {
    const name = String(body.name ?? "").trim();
    if (!name) return { error: errorBody("errors.rule_name_required", {}, lang) };
    if (name.length > 120) return { error: errorBody("errors.rule_name_required", {}, lang) };
    out.name = name;
  }

  if (body.conditions_op !== undefined) {
    if (body.conditions_op !== "and" && body.conditions_op !== "or") {
      return { error: errorBody("errors.rule_invalid_condition", {}, lang) };
    }
    out.conditions_op = body.conditions_op;
  }

  if (body.conditions !== undefined) {
    const conditions = Array.isArray(body.conditions) ? body.conditions : null;
    if (!conditions || conditions.length === 0 || conditions.length > MAX_CONDITIONS) {
      return { error: errorBody("errors.rule_conditions_required", {}, lang) };
    }
    const checked: { field: string; op: string; value: unknown }[] = [];
    for (const condition of conditions as Record<string, unknown>[]) {
      const field = String(condition?.field ?? "");
      const op = String(condition?.op ?? "");
      if (!RULE_FIELDS.includes(field) || !RULE_OPS.includes(op)) {
        return { error: errorBody("errors.rule_invalid_condition", {}, lang) };
      }
      if (NUMERIC_FIELDS.includes(field) && TEXT_ONLY_OPS.includes(op)) {
        return { error: errorBody("errors.rule_invalid_condition", {}, lang) };
      }
      let value = condition?.value;
      if (NUMERIC_FIELDS.includes(field) && field !== "date") {
        const number = typeof value === "string" ? Number(value) : value;
        if (typeof number !== "number" || !Number.isFinite(number)) {
          return { error: errorBody("errors.rule_invalid_condition", {}, lang) };
        }
        value = number;
      } else {
        value = String(value ?? "").trim();
        if (!value) return { error: errorBody("errors.rule_invalid_condition", {}, lang) };
      }
      if (op === "regex") {
        try {
          compilePattern(value);
        } catch {
          return { error: errorBody("errors.rule_pattern_invalid", {}, lang) };
        }
      }
      checked.push({ field, op, value });
    }
    out.conditions = checked;
  } else if (!partial && requireName) {
    return { error: errorBody("errors.rule_conditions_required", {}, lang) };
  }

  if (body.actions !== undefined) {
    const actions = Array.isArray(body.actions) ? body.actions : null;
    if (!actions || actions.length === 0 || actions.length > MAX_ACTIONS) {
      return { error: errorBody("errors.rule_actions_required", {}, lang) };
    }
    const checked: { op: string; value: unknown }[] = [];
    for (const action of actions as Record<string, unknown>[]) {
      const op = String(action?.op ?? "");
      if (!RULE_ACTIONS.includes(op)) {
        return { error: errorBody("errors.rule_invalid_action", {}, lang) };
      }
      if (ID_OPS.includes(op)) {
        const id = asInt(action?.value);
        if (id === null || id <= 0) {
          return { error: errorBody("errors.rule_invalid_action", {}, lang) };
        }
        checked.push({ op, value: id });
        continue;
      }
      if (NOTE_OPS.includes(op)) {
        const text = String(action?.value ?? "").trim();
        if (!text || text.length > MAX_NOTE) {
          return { error: errorBody("errors.rule_invalid_action", {}, lang) };
        }
        checked.push({ op, value: text });
        continue;
      }
      return { error: errorBody("errors.rule_invalid_action", {}, lang) };
    }
    out.actions = checked;
  } else if (!partial && requireName) {
    return { error: errorBody("errors.rule_actions_required", {}, lang) };
  }

  if (body.priority !== undefined) {
    const priority = asInt(body.priority);
    if (priority === null || priority < 0 || priority > 9999) {
      return { error: errorBody("errors.bad_request", {}, lang) };
    }
    out.priority = priority;
  }

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") {
      return { error: errorBody("errors.bad_request", {}, lang) };
    }
    out.is_active = body.is_active;
  }

  return { rule: out };
}

export { asInt };
