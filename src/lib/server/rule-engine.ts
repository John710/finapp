/**
 * FinApp - the rule engine: "anything from the supermarket is Food", evaluated.
 *
 * A rule is `{ conditions_op, conditions: [{ field, op, value }], actions: [{ op, value }] }` and a
 * transaction is a plain object. Nothing here touches the database: the caller loads the rules,
 * this decides what the row should look like, and the caller writes it. That is what makes the
 * whole thing testable and what keeps a rule from running a query per row of an import.
 *
 * Text is compared after normalization (upper case, accents stripped), because a bank writes
 * "ПЯТЁРОЧКА" one day and "Пятерочка" the next. A regular expression that matches an empty string
 * is refused when the rule is saved: it would swallow every row of the ledger.
 */

export interface RuleCondition {
  field?: string;
  op?: string;
  value?: unknown;
}

export interface RuleAction {
  op?: string;
  value?: unknown;
}

export interface RuleLike {
  id?: number;
  priority?: number;
  conditions_op?: string;
  conditions?: RuleCondition[];
  actions?: RuleAction[];
}

export type TxLike = Record<string, unknown> & {
  amount?: unknown;
  type?: string;
  note?: unknown;
  original_note?: unknown;
  category_id?: unknown;
  tags?: unknown;
};

export interface RulePatch {
  category_id?: number;
  note?: string;
  original_note?: unknown;
  tags?: number[];
}

/** The fields a condition may look at. */
export const RULE_FIELDS = ["note", "amount", "date", "type", "account_id", "category_id"];

/** The comparisons a condition may use. */
export const RULE_OPS = [
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "equals",
  "not_equals",
  "regex",
  "gt",
  "gte",
  "lt",
  "lte",
];

/** The changes a rule may make. */
export const RULE_ACTIONS = ["set_category", "set_note", "append_note", "add_tag"];

/** The note column is text; a rule must not write past what the API accepts. */
export const NOTE_MAX_LENGTH = 1000;

/** Upper case, accents stripped: the form every text comparison uses. */
export function normalizeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

/**
 * A pattern ready to be matched, or a thrown error the API turns into a 400.
 * A pattern that matches the empty string is refused: it would match everything.
 */
export function compilePattern(pattern: unknown): RegExp {
  const source = normalizeText(pattern);
  if (!source) throw new Error("empty pattern");
  let compiled: RegExp;
  try {
    compiled = new RegExp(source, "i");
  } catch {
    throw new Error("invalid regular expression");
  }
  if (compiled.test("")) throw new Error("pattern matches an empty string");
  return compiled;
}

/** The amount as a condition compares it: credits positive, debits negative. */
function signedAmount(tx: TxLike): number {
  const amount = Math.abs(Number(tx.amount) || 0);
  return tx.type === "income" ? amount : -amount;
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

/** The value of one field, in the shape its comparisons expect. */
function fieldValue(tx: TxLike, field: string): unknown {
  switch (field) {
    case "amount":
      return signedAmount(tx);
    case "account_id":
    case "category_id":
      return tx[field] === null || tx[field] === undefined ? null : Number(tx[field]);
    default:
      return tx[field] === null || tx[field] === undefined ? "" : String(tx[field]);
  }
}

function compareText(op: string, actual: unknown, expected: unknown): boolean {
  const haystack = normalizeText(actual);
  const needle = normalizeText(expected);
  switch (op) {
    case "contains":
      return haystack.includes(needle);
    case "not_contains":
      return !haystack.includes(needle);
    case "starts_with":
      return haystack.startsWith(needle);
    case "ends_with":
      return haystack.endsWith(needle);
    case "equals":
      return haystack === needle;
    case "not_equals":
      return haystack !== needle;
    case "regex":
      return compilePattern(expected).test(haystack);
    default:
      return false;
  }
}

function compareNumber(op: string, actual: unknown, expected: unknown): boolean {
  const left = asNumber(actual);
  const right = asNumber(expected);
  if (left === null || right === null) return false;
  switch (op) {
    case "gt":
      return left > right;
    case "gte":
      return left >= right;
    case "lt":
      return left < right;
    case "lte":
      return left <= right;
    case "equals":
      return left === right;
    case "not_equals":
      return left !== right;
    default:
      return false;
  }
}

/** Whether one condition holds for this row. An unknown field or op never matches. */
export function matchesCondition(condition: RuleCondition | null | undefined, tx: TxLike): boolean {
  if (!condition || typeof condition !== "object") return false;
  const { field, op, value } = condition;
  if (!field || !op || !RULE_FIELDS.includes(field) || !RULE_OPS.includes(op)) return false;

  if (field === "amount" || field === "account_id" || field === "category_id") {
    if (op === "contains" || op === "not_contains" || op === "starts_with" || op === "ends_with") {
      // A number has no text to search; the API refuses such a rule when it is saved.
      return false;
    }
    return compareNumber(op, fieldValue(tx, field), value);
  }

  if (field === "date") {
    const actual = String(fieldValue(tx, "date")).slice(0, 10);
    const expected = String(value ?? "").slice(0, 10);
    if (op === "equals") return actual === expected;
    if (op === "not_equals") return actual !== expected;
    if (op === "gt") return actual > expected;
    if (op === "gte") return actual >= expected;
    if (op === "lt") return actual < expected;
    if (op === "lte") return actual <= expected;
    return false;
  }

  return compareText(op, fieldValue(tx, field), value);
}

/** Whether every (or any) condition holds, per the rule's operator. */
export function ruleMatches(rule: RuleLike | null | undefined, tx: TxLike): boolean {
  const conditions = Array.isArray(rule?.conditions) ? rule.conditions : [];
  if (conditions.length === 0) return false;
  const results = conditions.map((condition) => matchesCondition(condition, tx));
  return rule?.conditions_op === "or" ? results.some(Boolean) : results.every(Boolean);
}

/**
 * The rules that match, in the order they run (priority, then id).
 *
 * `is_active` is not looked at here: the caller loads the active ones only.
 */
export function selectMatchingRules(rules: RuleLike[] | null | undefined, tx: TxLike): RuleLike[] {
  return (Array.isArray(rules) ? rules : [])
    .filter((rule) => ruleMatches(rule, tx))
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100) || (a.id ?? 0) - (b.id ?? 0));
}

/**
 * A row with the rules applied.
 *
 * The first rule that sets a category wins (a later rule may still add a tag or a note); a category
 * the row already has is never replaced, because a person's own choice outranks a rule. An action
 * naming something that no longer exists is skipped by the caller, which checks the ids it passes
 * in `known`: a stale id must not take a whole import down with it.
 *
 * Returns the patch and the ids of the rules that matched, so the interface can say what happened.
 */
export function applyRules(
  rules: RuleLike[],
  tx: TxLike,
  { known = null }: { known?: { categories: Set<number>; tags: Set<number> } | null } = {},
): { patch: RulePatch; matchedRuleIds: number[] } {
  const patch: RulePatch = {};
  const matchedRuleIds: number[] = [];
  const tags = new Set<number>(Array.isArray(tx.tags) ? (tx.tags as unknown[]).map(Number) : []);
  let categorySet = tx.category_id !== null && tx.category_id !== undefined;
  let note = tx.note === null || tx.note === undefined ? "" : String(tx.note);
  let noteChanged = false;

  for (const rule of selectMatchingRules(rules, tx)) {
    if (rule.id !== undefined) matchedRuleIds.push(rule.id);
    for (const action of Array.isArray(rule.actions) ? rule.actions : []) {
      const op = action?.op;
      const value = action?.value;
      if (!op || !RULE_ACTIONS.includes(op)) continue;

      if (op === "set_category") {
        if (categorySet) continue;
        const categoryId = asNumber(value);
        if (categoryId === null) continue;
        if (known && !known.categories.has(categoryId)) continue;
        patch.category_id = categoryId;
        categorySet = true;
        continue;
      }

      if (op === "set_note") {
        const next = String(value ?? "").trim();
        if (!next || next === note) continue;
        if (patch.original_note === undefined && tx.original_note == null) {
          patch.original_note = tx.note ?? null;
        }
        note = next;
        noteChanged = true;
        continue;
      }

      if (op === "append_note") {
        const addition = String(value ?? "").trim();
        if (!addition || note.includes(addition)) continue;
        const next = note ? `${note} ${addition}` : addition;
        // A note past the column would fail the write and the batch with it.
        if (next.length > NOTE_MAX_LENGTH) continue;
        note = next;
        noteChanged = true;
        continue;
      }

      if (op === "add_tag") {
        const tagId = asNumber(value);
        if (tagId === null) continue;
        if (known && !known.tags.has(tagId)) continue;
        tags.add(tagId);
      }
    }
  }

  if (noteChanged) patch.note = note;
  if (tags.size > 0) patch.tags = Array.from(tags);

  return { patch, matchedRuleIds };
}
