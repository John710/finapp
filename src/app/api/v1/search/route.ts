import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { bestScore, normalizeQuery } from "@/lib/search";
import { loadVisibleRules } from "@/lib/server/recurring-rules";
import { visibleAccountIds } from "@/lib/server/visibility";

/**
 * GET /api/v1/search?q=<term> — one search over everything the ledger holds.
 *
 * Groups, in order: accounts, categories, tags, transactions (by note,
 * category and account), budgets, debts, goals and recurring rules. Every
 * group is scored with the suite matcher (exact > prefix > substring >
 * subsequence) and capped; the palette renders them in this order.
 */

export type SearchAction = "navigate";

export interface SearchItem {
  id: string;
  label: string;
  sublabel?: string;
  action: SearchAction;
  href?: string;
}

interface ScoredItem extends SearchItem {
  score: number;
}

/** GET /api/v1/search?q=<term> */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  const query = normalizeQuery(request.nextUrl.searchParams.get("q") ?? "");
  if (query.length < 2) return NextResponse.json({ groups: [] });

  const groupItems = new Map<string, ScoredItem[]>();
  const add = (group: string, item: Omit<ScoredItem, "score">, fields: string[]) => {
    const score = bestScore(fields, query);
    if (score === null) return;
    const list = groupItems.get(group) ?? [];
    list.push({ ...item, score });
    groupItems.set(group, list);
  };

  const visible = await visibleAccountIds(userId);

  const [accountRows, categoryRows, tagRows, budgetRows, goalRows] = await Promise.all([
    visible.length
      ? db.select().from(schema.accounts).where(inArray(schema.accounts.id, visible))
      : Promise.resolve([]),
    db.select().from(schema.categories),
    db.select().from(schema.tags),
    db
      .select({ budget: schema.budgets, categoryName: schema.categories.name })
      .from(schema.budgets)
      .leftJoin(schema.categories, eq(schema.categories.id, schema.budgets.categoryId))
      .where(eq(schema.budgets.userId, userId)),
    db.select().from(schema.goals).where(eq(schema.goals.userId, userId)),
  ]);

  for (const row of accountRows) {
    add(
      "accounts",
      {
        id: `account-${row.id}`,
        label: row.name,
        sublabel: row.currency,
        action: "navigate",
        href: "/accounts",
      },
      [row.name],
    );
  }

  for (const row of categoryRows) {
    add(
      "categories",
      {
        id: `category-${row.id}`,
        label: row.name,
        sublabel: row.type,
        action: "navigate",
        href: "/categories",
      },
      [row.name],
    );
  }

  for (const row of tagRows) {
    add("tags", { id: `tag-${row.id}`, label: row.name, action: "navigate", href: "/tags" }, [
      row.name,
    ]);
  }

  if (visible.length) {
    const txRows = await db
      .select({
        tx: schema.transactions,
        categoryName: schema.categories.name,
        accountName: schema.accounts.name,
        accountCurrency: schema.accounts.currency,
      })
      .from(schema.transactions)
      .innerJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
      .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
      .where(inArray(schema.transactions.accountId, visible))
      .orderBy(desc(schema.transactions.date), desc(schema.transactions.id))
      .limit(200);
    for (const row of txRows) {
      const label = row.tx.note?.trim() || row.categoryName || row.tx.type;
      if (!label) continue;
      const sublabel = [
        String(row.tx.date),
        `${row.tx.amount} ${row.accountCurrency}`,
        row.accountName,
      ]
        .filter(Boolean)
        .join(" · ");
      add(
        "transactions",
        {
          id: `tx-${row.tx.id}`,
          label,
          sublabel: sublabel || undefined,
          action: "navigate",
          href: `/transactions?search=${encodeURIComponent(label)}`,
        },
        [row.tx.note ?? "", row.categoryName ?? "", row.accountName],
      );
    }
  }

  for (const row of budgetRows) {
    if (!row.categoryName) continue;
    add(
      "budgets",
      {
        id: `budget-${row.budget.id}`,
        label: row.categoryName,
        sublabel: `${row.budget.amount} ${row.budget.currency}`,
        action: "navigate",
        href: "/budgets",
      },
      [row.categoryName],
    );
  }

  const shareRows = await db
    .select({ entityId: schema.entityShares.entityId })
    .from(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "debt"),
        or(eq(schema.entityShares.sharedWith, userId), isNull(schema.entityShares.sharedWith)),
      ),
    );
  const sharedDebtIds = shareRows
    .filter((r) => r.entityId !== null)
    .map((r) => r.entityId as number);
  const debtRows = await db
    .select()
    .from(schema.debts)
    .where(
      sharedDebtIds.length
        ? or(eq(schema.debts.userId, userId), inArray(schema.debts.id, sharedDebtIds))
        : eq(schema.debts.userId, userId),
    );
  for (const row of debtRows) {
    const label = row.name?.trim() || row.counterparty?.trim() || "";
    if (!label) continue;
    add(
      "debts",
      {
        id: `debt-${row.id}`,
        label,
        sublabel: row.counterparty || undefined,
        action: "navigate",
        href: "/debts",
      },
      [row.name ?? "", row.counterparty ?? ""],
    );
  }

  for (const row of goalRows) {
    add(
      "goals",
      {
        id: `goal-${row.id}`,
        label: row.name,
        sublabel: `${row.targetAmount} ${row.currency}`,
        action: "navigate",
        href: "/goals",
      },
      [row.name],
    );
  }

  for (const rule of await loadVisibleRules(userId, { orderByNextDate: false })) {
    const label = rule.note?.trim() || rule.category_name || rule.type;
    if (!label) continue;
    add(
      "recurring",
      {
        id: `rule-${rule.id}`,
        label,
        sublabel: rule.category_name || undefined,
        action: "navigate",
        href: "/recurring",
      },
      [rule.note ?? "", rule.category_name ?? ""],
    );
  }

  const caps: Record<string, number> = {
    accounts: 10,
    categories: 10,
    tags: 10,
    transactions: 10,
    budgets: 8,
    debts: 8,
    goals: 8,
    recurring: 8,
  };
  const order = [
    "accounts",
    "categories",
    "tags",
    "transactions",
    "budgets",
    "debts",
    "goals",
    "recurring",
  ];
  const groups = order
    .map((key) => {
      const items = (groupItems.get(key) ?? [])
        .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
        .slice(0, caps[key] ?? 10)
        .map(({ score: _score, ...item }) => item);
      return items.length > 0 ? { key, items } : null;
    })
    .filter((group) => group !== null);

  return NextResponse.json({ groups });
}
