import Decimal from "decimal.js";
import { and, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { convertAmountDecimal, loadRates } from "@/lib/server/currency";
import { isUniqueViolation } from "@/lib/sql-errors";

function dateText(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function periodBounds(period: string): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "week") {
    const mondayOffset = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - mondayOffset);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return { start: dateText(start), end: dateText(end) };
  }
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  return { start: dateText(start), end: dateText(end) };
}

/**
 * GET /api/v1/budgets — budgets visible to the caller (own + shared) with
 * live progress: spent is converted into the budget currency using live
 * rates, over the CURRENT period window. Split parents are excluded to
 * avoid double counting (their children carry the categories).
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  const [budgetRows, rates] = await Promise.all([
    db
      .select({
        budget: schema.budgets,
        categoryName: schema.categories.name,
        categoryColor: schema.categories.color,
        ownerDisplayUsername: schema.users.displayUsername,
        ownerUsername: schema.users.username,
      })
      .from(schema.budgets)
      .leftJoin(schema.categories, eq(schema.categories.id, schema.budgets.categoryId))
      .innerJoin(schema.users, eq(schema.users.id, schema.budgets.userId))
      .where(
        and(
          eq(schema.budgets.isActive, true),
          or(
            eq(schema.budgets.userId, userId),
            sql`exists (select 1 from ${schema.entityShares} es where es.entity_type = 'budget' and es.entity_id = ${schema.budgets.id} and es.owner_id = ${schema.budgets.userId} and (es.shared_with = ${userId} or es.shared_with is null))`,
          ),
        ),
      )
      .orderBy(desc(schema.budgets.createdAt)),
    loadRates(),
  ]);

  // Which of the caller's own budgets are shared at all (for is_shared).
  const ownShares = await db
    .select({ entityId: schema.entityShares.entityId })
    .from(schema.entityShares)
    .where(
      and(eq(schema.entityShares.entityType, "budget"), eq(schema.entityShares.ownerId, userId)),
    );
  const sharedOwnIds = new Set(ownShares.map((s) => s.entityId));

  if (budgetRows.length === 0) return NextResponse.json([]);
  const budgetIds = budgetRows.map((r) => r.budget.id);

  const tagRows = await db
    .select({
      budgetId: schema.budgetTags.budgetId,
      id: schema.tags.id,
      name: schema.tags.name,
      color: schema.tags.color,
    })
    .from(schema.budgetTags)
    .innerJoin(schema.tags, eq(schema.tags.id, schema.budgetTags.tagId))
    .where(inArray(schema.budgetTags.budgetId, budgetIds));
  const tagsByBudget = new Map<number, { id: number; name: string; color: string | null }[]>();
  for (const row of tagRows) {
    const list = tagsByBudget.get(row.budgetId) ?? [];
    list.push({ id: row.id, name: row.name, color: row.color });
    tagsByBudget.set(row.budgetId, list);
  }

  // Spending per budget: the budget OWNER's ledger, matching the category or
  // any of the budget's tags, inside the budget's current period window.
  const spentByBudget = new Map<number, Decimal>();
  for (const { budget } of budgetRows) {
    const { start, end } = periodBounds(budget.period);
    const budgetTagIds = (tagsByBudget.get(budget.id) ?? []).map((t) => t.id);
    let taggedTxIds: number[] = [];
    if (budgetTagIds.length > 0) {
      const links = await db
        .select({ transactionId: schema.transactionTags.transactionId })
        .from(schema.transactionTags)
        .where(inArray(schema.transactionTags.tagId, budgetTagIds));
      taggedTxIds = links.map((l) => l.transactionId);
    }
    const match = budget.categoryId
      ? or(
          eq(schema.transactions.categoryId, budget.categoryId),
          taggedTxIds.length > 0 ? inArray(schema.transactions.id, taggedTxIds) : undefined,
        )
      : taggedTxIds.length > 0
        ? inArray(schema.transactions.id, taggedTxIds)
        : undefined;
    if (!match) continue;
    const txRows = await db
      .select({
        amount: schema.transactions.amount,
        currency: schema.accounts.currency,
      })
      .from(schema.transactions)
      .innerJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
      .where(
        and(
          eq(schema.transactions.userId, budget.userId),
          match,
          eq(schema.transactions.type, "expense"),
          eq(schema.transactions.isSplit, false),
          gte(schema.transactions.date, start),
          lt(schema.transactions.date, end),
        ),
      );
    let spent = new Decimal(0);
    for (const tx of txRows) {
      const converted = convertAmountDecimal(tx.amount, tx.currency, budget.currency, rates);
      if (converted === null) {
        console.warn(
          `Budget spent conversion failed: ${tx.currency} -> ${budget.currency} for budget ${budget.id}`,
        );
      }
      spent = spent.plus(converted ?? new Decimal(tx.amount));
    }
    spentByBudget.set(budget.id, spent);
  }

  return NextResponse.json(
    toSnakeKeys(
      budgetRows.map((r) => {
        const spent = spentByBudget.get(r.budget.id) ?? new Decimal(0);
        const amount = new Decimal(r.budget.amount);
        return {
          ...r.budget,
          category_name: r.categoryName,
          category_color: r.categoryColor,
          owner_login:
            r.budget.userId === userId ? null : (r.ownerUsername ?? r.ownerDisplayUsername),
          is_shared: r.budget.userId === userId ? sharedOwnIds.has(r.budget.id) : false,
          tags: tagsByBudget.get(r.budget.id) ?? [],
          spent: spent.toNumber(),
          progress: amount.gt(0) ? Math.round(spent.div(amount).times(100).toNumber()) : 0,
        };
      }),
    ),
  );
}

interface BudgetBody {
  category_id?: number | null;
  tag_ids?: number[];
  amount?: number;
  currency?: string;
  period?: string;
  start_date?: string;
  is_active?: boolean;
}

function todayText(): string {
  return dateText(new Date());
}

/** POST /api/v1/budgets — a category and/or tags are required as the target. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as BudgetBody;

  if (!body.category_id && !body.tag_ids?.length) {
    return jsonError("errors.budget_target_required", lang, 400);
  }
  if (body.category_id) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, body.category_id))
      .limit(1);
    if (cats.length === 0) return jsonError("errors.category_not_found", lang, 404);
  }
  const tagIds = body.tag_ids ?? [];
  if (tagIds.length > 0) {
    const tags = await db
      .select({ id: schema.tags.id })
      .from(schema.tags)
      .where(inArray(schema.tags.id, [...new Set(tagIds)]));
    if (tags.length !== new Set(tagIds).size) {
      return jsonError("errors.invalid_tags", lang, 400);
    }
  }

  try {
    const created = await insertReturning(
      schema.budgets,
      {
        userId,
        categoryId: body.category_id || null,
        amount: String(body.amount),
        currency: body.currency || "USD",
        period: body.period as string,
        startDate: body.start_date || todayText(),
        createdAt: storageNow(),
      },
      schema.budgets.id,
    );
    if (tagIds.length > 0) {
      await db
        .insert(schema.budgetTags)
        .values([...new Set(tagIds)].map((tagId) => ({ budgetId: created.id, tagId })));
    }
    return NextResponse.json(toSnakeKeys(created), { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}
