/**
 * FinApp — reads every recurring_rules query the product makes. Sharing one
 * loader keeps the family-sharing scope and the paid/skipped lookups
 * identical for the REST routes, the dashboard and the reports. Ported from
 * the former backend service to Drizzle.
 */
import Decimal from "decimal.js";
import { eq, inArray } from "drizzle-orm";
import type { NextResponse } from "next/server";
import { jsonError, toSnakeKeys } from "../auth-session.ts";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { currencyDigits } from "./debt-schedule.ts";
import {
  dueOccurrence,
  monthlyEquivalent,
  nextOccurrenceAfter,
  type RawRule,
  statusOf,
} from "./recurring-schedule.ts";
import { visibleAccountIds } from "./visibility.ts";

export type RuleView = RawRule & {
  account_name: string | null;
  category_name: string | null;
  owner_login: string | null;
  is_owner: boolean;
  is_shared: boolean;
};

type RuleRow = typeof schema.recurringRules.$inferSelect;

function toRawRule(row: RuleRow): RawRule {
  return toSnakeKeys(row) as RawRule;
}

/**
 * Rules visible to the caller (own + shared), enriched with the account name
 * (only when the caller can see that account), category name, owner login,
 * is_owner and is_shared.
 */
export async function loadVisibleRules(
  userId: number,
  { orderByNextDate = true }: { orderByNextDate?: boolean } = {},
): Promise<RuleView[]> {
  const own = await db
    .select()
    .from(schema.recurringRules)
    .where(eq(schema.recurringRules.userId, userId));

  const shares = await db
    .select()
    .from(schema.entityShares)
    .where(eq(schema.entityShares.entityType, "recurring"));
  const sharedIds = [
    ...new Set(
      shares.filter((s) => s.sharedWith === userId || s.sharedWith === null).map((s) => s.entityId),
    ),
  ];
  const shared =
    sharedIds.length > 0
      ? await db
          .select()
          .from(schema.recurringRules)
          .where(inArray(schema.recurringRules.id, sharedIds))
      : [];

  const byId = new Map<number, RuleRow>();
  for (const row of own) byId.set(row.id, row);
  for (const row of shared) {
    const applicable = shares.filter(
      (s) =>
        s.entityId === row.id &&
        s.ownerId === row.userId &&
        (s.sharedWith === userId || s.sharedWith === null),
    );
    if (applicable.length > 0 && !byId.has(row.id)) byId.set(row.id, row);
  }

  const rules = [...byId.values()];
  const visible = new Set(await visibleAccountIds(userId));
  const accountIds = [...new Set(rules.map((r) => r.accountId))];
  const categoryIds = [
    ...new Set(rules.map((r) => r.categoryId).filter((id): id is number => id !== null)),
  ];
  const [accounts, categories] = await Promise.all([
    accountIds.length > 0
      ? db.select().from(schema.accounts).where(inArray(schema.accounts.id, accountIds))
      : Promise.resolve([]),
    categoryIds.length > 0
      ? db.select().from(schema.categories).where(inArray(schema.categories.id, categoryIds))
      : Promise.resolve([]),
  ]);
  const accountsById = new Map(accounts.map((a) => [a.id, a]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const ownerIds = [...new Set(rules.map((r) => r.userId))];
  const owners =
    ownerIds.length > 0
      ? await db
          .select({
            id: schema.users.id,
            login: schema.users.login,
            username: schema.users.username,
            displayUsername: schema.users.displayUsername,
          })
          .from(schema.users)
          .where(inArray(schema.users.id, ownerIds))
      : [];
  const ownersById = new Map(owners.map((u) => [u.id, u]));
  const sharedAnywhere = new Set(
    shares.filter((s) => s.ownerId !== undefined).map((s) => s.entityId),
  );

  const views = rules.map((row) => {
    const account = accountsById.get(row.accountId);
    const owner = ownersById.get(row.userId);
    return {
      ...toRawRule(row),
      account_name: account && visible.has(account.id) ? account.name : null,
      category_name: row.categoryId ? (categoriesById.get(row.categoryId)?.name ?? null) : null,
      owner_login:
        row.userId === userId
          ? null
          : (owner?.displayUsername ?? owner?.username ?? owner?.login ?? null),
      is_owner: row.userId === userId,
      is_shared: row.userId === userId ? sharedAnywhere.has(row.id) : false,
    };
  });

  if (orderByNextDate) {
    views.sort((a, b) => {
      const da = a.next_date ? String(a.next_date) : null;
      const dbd = b.next_date ? String(b.next_date) : null;
      if (da === null && dbd === null) return 0;
      if (da === null) return 1;
      if (dbd === null) return -1;
      return da.localeCompare(dbd);
    });
  } else {
    views.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  }
  return views;
}

/** The server's calendar today (YYYY-MM-DD, process timezone). */
export function serverTodayText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function upcoming(
  rule: RawRule,
  today: string,
  paidSet: Set<string>,
  skipSet: Set<string>,
): string | null {
  let date = nextOccurrenceAfter(rule, today);
  for (let guard = 0; guard < 500 && date && (paidSet.has(date) || skipSet.has(date)); guard++) {
    date = nextOccurrenceAfter(rule, date);
  }
  return date;
}

/** The list shape: the row plus status, monthly equivalent and the two dates. */
export function enrichRule(
  rule: RuleView,
  today: string,
  paidSet: Set<string>,
  skipSet: Set<string>,
): Record<string, unknown> {
  return {
    ...rule,
    status: statusOf(rule, today, paidSet, skipSet),
    // Shown at the currency's own precision: 2 for USD, 8 for a crypto
    // ticker, so a small crypto rule is not printed as 0.00.
    monthly_equivalent: new Decimal(monthlyEquivalent(rule)).toFixed(currencyDigits(rule.currency)),
    // The occurrence pay/skip/run-now act on — overdue rules point backwards
    // from today here, while next_occurrence always looks forwards.
    due_date: dueOccurrence(rule, today, paidSet, skipSet),
    next_occurrence: upcoming(rule, today, paidSet, skipSet),
  };
}

/** Loads a rule the caller owns (for edit/pay/skip/run-now), or the error response. */
export async function ownedRuleOrResponse(
  userId: number,
  id: number,
  lang: string,
): Promise<{ rule: RuleView } | { response: NextResponse }> {
  const rule = await loadRule(userId, id);
  if (!rule) return { response: jsonError("errors.rule_not_found", lang, 404) };
  if (rule.user_id !== userId)
    return { response: jsonError("errors.rule_not_editable", lang, 403) };
  return { rule };
}

/** One visible rule by id (enriched like the list), or null. */
export async function loadRule(userId: number, id: number): Promise<RuleView | null> {
  const rules = await loadVisibleRules(userId);
  return rules.find((r) => r.id === id) ?? null;
}

/**
 * Per-rule date sets for the two kinds of exception: an occurrence is paid
 * when a transaction carries the rule, and skipped when the exceptions
 * table says so.
 */
export async function loadOccurrenceFlags(ruleIds: number[]): Promise<{
  paid: Map<number, Set<string>>;
  skipped: Map<number, Set<string>>;
}> {
  const paid = new Map<number, Set<string>>();
  const skipped = new Map<number, Set<string>>();
  if (ruleIds.length === 0) return { paid, skipped };
  const txRows = await db
    .select({
      ruleId: schema.transactions.recurringRuleId,
      date: schema.transactions.date,
    })
    .from(schema.transactions)
    .where(inArray(schema.transactions.recurringRuleId, ruleIds));
  for (const row of txRows) {
    if (row.ruleId === null) continue;
    const set = paid.get(row.ruleId) ?? new Set<string>();
    set.add(String(row.date).slice(0, 10));
    paid.set(row.ruleId, set);
  }
  const skipRows = await db
    .select({
      ruleId: schema.recurringExceptions.ruleId,
      date: schema.recurringExceptions.occurrenceDate,
    })
    .from(schema.recurringExceptions)
    .where(inArray(schema.recurringExceptions.ruleId, ruleIds));
  for (const row of skipRows) {
    const set = skipped.get(row.ruleId) ?? new Set<string>();
    set.add(String(row.date).slice(0, 10));
    skipped.set(row.ruleId, set);
  }
  return { paid, skipped };
}
