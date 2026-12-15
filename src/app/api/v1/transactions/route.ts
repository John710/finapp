import Decimal from "decimal.js";
import { and, count, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody, t } from "@/lib/i18n-server";
import { parseTransactionKindFields } from "@/lib/server/card-debt";
import { notify } from "@/lib/server/notify";
import { applyRulesToTransaction } from "@/lib/server/rule-service";
import { parseDate } from "@/lib/server/statement-amounts";
import { creditedTransferAmount, signedAmount } from "@/lib/server/transfers";
import { accountForWrite, visibleAccountIds } from "@/lib/server/visibility";

type TxRow = typeof schema.transactions.$inferSelect;

/** Local YYYY-MM-DD for a Date. */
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

async function adjustBalance(accountId: number, ownerId: number, delta: string): Promise<void> {
  await db
    .update(schema.accounts)
    .set({ balance: sql`${schema.accounts.balance} + ${delta}` })
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)));
}

async function notifyOverdrawn(
  account: { id: number; name: string; balance: string },
  ownerId: number,
): Promise<void> {
  if (!new Decimal(account.balance).lt(0)) return;
  const lang = await getUserLang(ownerId);
  await notify(ownerId, {
    type: "account_overdrawn",
    title: t("notifications.account_overdrawn", {}, lang),
    message: t(
      "notifications.account_overdrawn_body",
      { name: account.name, balance: account.balance },
      lang,
    ),
    data: { entity_id: account.id, url: "/accounts" },
    channels: ["bell", "push", "shoutrrr"],
    dedupeKey: `account_overdrawn:${account.id}`,
  });
}

/** GET /api/v1/transactions — filtered, paged list over the visible accounts. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const q = request.nextUrl.searchParams;
  // The former schema validated these (400 on garbage), it did not clamp.
  const rawLimit = q.get("limit");
  let limit = 50;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 200) {
      return jsonError("errors.invalid_request", lang, 400);
    }
    limit = Number(rawLimit);
  }
  const rawOffset = q.get("offset");
  let offset = 0;
  if (rawOffset !== null) {
    if (!/^\d+$/.test(rawOffset)) {
      return jsonError("errors.invalid_request", lang, 400);
    }
    offset = Number(rawOffset);
  }
  for (const key of ["from", "to"] as const) {
    const value = q.get(key);
    if (value !== null && parseDate(value, "YYYY-MM-DD") !== value) {
      return jsonError("errors.invalid_request", lang, 400);
    }
  }

  const visible = await visibleAccountIds(userId);
  const empty = NextResponse.json({ items: [], total: 0, limit, offset });
  if (visible.length === 0) return empty;

  const conditions = [inArray(schema.transactions.accountId, visible)];
  const accountId = q.get("account_id");
  if (accountId) {
    if (!visible.includes(Number(accountId))) return empty;
    conditions.push(eq(schema.transactions.accountId, Number(accountId)));
  }
  const categoryId = q.get("category_id");
  if (categoryId) conditions.push(eq(schema.transactions.categoryId, Number(categoryId)));
  const type = q.get("type");
  if (type) conditions.push(eq(schema.transactions.type, type));
  const from = q.get("from");
  if (from) conditions.push(gte(schema.transactions.date, from));
  const to = q.get("to");
  if (to) conditions.push(lte(schema.transactions.date, to));
  const search = q.get("search");
  if (search) {
    const escaped = search.replace(/[\\%_]/g, (m) => `\\${m}`).toLowerCase();
    conditions.push(sql`lower(${schema.transactions.note}) like ${`%${escaped}%`}`);
  }
  const tagId = q.get("tag_id");
  if (tagId) {
    const links = await db
      .select({ transactionId: schema.transactionTags.transactionId })
      .from(schema.transactionTags)
      .where(eq(schema.transactionTags.tagId, Number(tagId)));
    conditions.push(
      inArray(
        schema.transactions.id,
        links.map((l) => l.transactionId),
      ),
    );
  }
  const where = and(...conditions);

  const [countRows, rows] = await Promise.all([
    db.select({ value: count() }).from(schema.transactions).where(where),
    db
      .select({
        tx: schema.transactions,
        accountName: schema.accounts.name,
        accountCurrency: schema.accounts.currency,
        accountType: schema.accounts.type,
        categoryName: schema.categories.name,
        categoryIcon: schema.categories.icon,
        categoryColor: schema.categories.color,
        ownerDisplayUsername: schema.users.displayUsername,
        ownerUsername: schema.users.username,
      })
      .from(schema.transactions)
      .leftJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
      .leftJoin(schema.categories, eq(schema.categories.id, schema.transactions.categoryId))
      .leftJoin(schema.users, eq(schema.users.id, schema.transactions.userId))
      .where(where)
      .orderBy(
        desc(schema.transactions.date),
        sql`case when ${schema.transactions.parentId} is null then 0 else 1 end asc`,
        schema.transactions.parentId,
        desc(schema.transactions.createdAt),
      )
      .limit(limit)
      .offset(offset),
  ]);

  const transactionIds = rows.map((r) => r.tx.id);
  const tagsMap = new Map<number, { id: number; name: string; color: string | null }[]>();
  if (transactionIds.length > 0) {
    const tagRows = await db
      .select({
        transactionId: schema.transactionTags.transactionId,
        id: schema.tags.id,
        name: schema.tags.name,
        color: schema.tags.color,
      })
      .from(schema.transactionTags)
      .innerJoin(schema.tags, eq(schema.tags.id, schema.transactionTags.tagId))
      .where(inArray(schema.transactionTags.transactionId, transactionIds));
    for (const row of tagRows) {
      const list = tagsMap.get(row.transactionId) ?? [];
      list.push({ id: row.id, name: row.name, color: row.color });
      tagsMap.set(row.transactionId, list);
    }
  }

  return NextResponse.json({
    items: rows.map((r) => ({
      ...(toSnakeKeys(r.tx) as Record<string, unknown>),
      account_name: r.accountName,
      account_currency: r.accountCurrency,
      account_type: r.accountType,
      category_name: r.categoryName,
      category_icon: r.categoryIcon,
      category_color: r.categoryColor,
      owner_login: r.ownerUsername ?? r.ownerDisplayUsername,
      tags: tagsMap.get(r.tx.id) ?? [],
    })),
    total: Number(countRows[0]?.value ?? 0),
    limit,
    offset,
  });
}

interface SplitInput {
  category_id: number;
  amount: number;
  note?: string;
}

interface CreateBody {
  account_id?: number;
  category_id?: number | null;
  amount?: number;
  type?: string;
  date?: string;
  note?: string;
  transfer_to_account_id?: number | null;
  tags?: number[];
  splits?: SplitInput[];
  operation_kind?: string;
  posting_date?: string | null;
  posting_status?: string;
}

/** POST /api/v1/transactions — create (with splits, transfers, rules, tags). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as CreateBody;
  const {
    account_id,
    category_id,
    amount,
    type,
    date,
    note,
    transfer_to_account_id,
    tags,
    splits,
  } = body;

  const fail = (key: string, status: number, params: Record<string, string | number> = {}) =>
    NextResponse.json(errorBody(key, params, lang), { status });

  if (account_id === undefined || amount === undefined || !type || !date) {
    return fail("errors.invalid_request", 400);
  }
  if (!(typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount <= 1e12)) {
    return fail("errors.invalid_request", 400);
  }
  if (parseDate(date, "YYYY-MM-DD") !== date) {
    return fail("errors.invalid_request", 400);
  }
  const kindParsed = parseTransactionKindFields(body);
  if (!kindParsed.ok) return fail("errors.invalid_request", 400);
  const kind = kindParsed.data;
  if (type === "transfer" && kind.postingStatus === "pending") {
    return fail("errors.invalid_request", 400);
  }

  if (type === "transfer") {
    if (!transfer_to_account_id) return fail("errors.transfer_target_required", 400);
    if (transfer_to_account_id === account_id) return fail("errors.transfer_target_same", 400);
  }

  const hasSplits = Array.isArray(splits) && splits.length > 0;
  if (hasSplits) {
    if (type === "transfer") return fail("errors.split_transfer", 400);
    const splitSum = splits.reduce((s, sp) => s.plus(sp.amount), new Decimal(0));
    if (!splitSum.equals(amount)) return fail("errors.split_sum_mismatch", 400);
    for (const sp of splits) {
      const cats = await db
        .select({ id: schema.categories.id })
        .from(schema.categories)
        .where(eq(schema.categories.id, sp.category_id))
        .limit(1);
      if (cats.length === 0) return fail("errors.category_not_found", 404);
    }
  }

  const sourceAcc = await accountForWrite(userId, account_id);
  if (!sourceAcc) return fail("errors.account_not_found", 404);
  const sourceOwner = sourceAcc.ownerId;

  let targetOwner: number | null = null;
  if (transfer_to_account_id) {
    const targetAcc = await accountForWrite(userId, transfer_to_account_id);
    if (!targetAcc) return fail("errors.transfer_target_not_found", 404);
    targetOwner = targetAcc.ownerId;
  }

  if (category_id) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, category_id))
      .limit(1);
    if (cats.length === 0) return fail("errors.category_not_found", 404);
  }

  // The transfer credit is computed before anything is written, so a
  // missing exchange rate aborts the whole operation cleanly.
  let targetAmount: string | null = null;
  if (type === "transfer" && transfer_to_account_id) {
    const credit = await creditedTransferAmount(amount, account_id, transfer_to_account_id);
    if (credit.amount === null) {
      return NextResponse.json(
        errorBody(
          "errors.exchange_rate_missing",
          { from: credit.sourceCurrency ?? "", to: credit.targetCurrency ?? "" },
          lang,
        ),
        { status: 400 },
      );
    }
    targetAmount = credit.amount;
  }

  // Auto-categorization: the rules of the account's owner run on every new
  // row. A transfer has no category and a split parent carries none either.
  let finalCategory = category_id ?? null;
  let finalNote = note ?? null;
  let finalTags = tags;
  let originalNote: string | null = null;
  if (type !== "transfer" && !hasSplits) {
    const { patch } = await applyRulesToTransaction(sourceOwner, {
      type,
      amount: Number(amount),
      date,
      note: note ?? "",
      account_id,
      category_id: category_id ?? null,
      tags: Array.isArray(tags) ? tags : [],
    });
    if (patch.category_id !== undefined) finalCategory = patch.category_id;
    if (patch.note !== undefined) finalNote = patch.note;
    if (patch.original_note !== undefined) originalNote = patch.original_note as string | null;
    if (patch.tags !== undefined) finalTags = patch.tags;
  }

  if (finalTags && finalTags.length > 0) {
    const tagRows = await db
      .select({ id: schema.tags.id })
      .from(schema.tags)
      .where(inArray(schema.tags.id, [...new Set(finalTags)]));
    if (tagRows.length !== new Set(finalTags).size) {
      return fail("errors.invalid_tags", 400);
    }
  }

  const created = await insertReturning(
    schema.transactions,
    {
      userId: sourceOwner,
      accountId: account_id,
      categoryId: finalCategory,
      amount: String(amount),
      type,
      date,
      note: finalNote,
      originalNote,
      transferToAccountId: transfer_to_account_id ?? null,
      operationKind: kind.operationKind,
      postingDate: kind.postingDate ?? date,
      postingStatus: kind.postingStatus,
      createdBy: userId,
      updatedAt: storageNow(),
    },
    schema.transactions.id,
  );
  const transaction: TxRow = created;

  if (finalTags && finalTags.length > 0) {
    await db
      .insert(schema.transactionTags)
      .values([...new Set(finalTags)].map((tagId) => ({ transactionId: transaction.id, tagId })));
  }

  // A pending (hold) movement does not change the stored balance yet; it
  // only reduces the available limit in the card-debt calculation.
  if (kind.postingStatus === "posted") {
    await adjustBalance(account_id, sourceOwner, signedAmount(amount, type));
  }

  if (hasSplits) {
    await db
      .update(schema.transactions)
      .set({ isSplit: true, categoryId: null })
      .where(eq(schema.transactions.id, transaction.id));
    for (const sp of splits) {
      await db.insert(schema.transactions).values({
        userId: sourceOwner,
        accountId: account_id,
        categoryId: sp.category_id,
        amount: String(sp.amount),
        type,
        date,
        note: sp.note || null,
        parentId: transaction.id,
        operationKind: kind.operationKind,
        postingDate: kind.postingDate ?? date,
        postingStatus: kind.postingStatus,
        createdBy: userId,
      });
    }
  }

  if (
    type === "transfer" &&
    transfer_to_account_id &&
    targetAmount !== null &&
    targetOwner !== null
  ) {
    await adjustBalance(transfer_to_account_id, targetOwner, targetAmount);
    const leg = await insertReturning(
      schema.transactions,
      {
        userId: targetOwner,
        accountId: transfer_to_account_id,
        categoryId: null,
        amount: targetAmount,
        type: "income",
        date,
        note: null,
        transferToAccountId: account_id,
        transferPairId: transaction.id,
        operationKind: "regular",
        postingDate: date,
        postingStatus: "posted",
        createdBy: userId,
      },
      schema.transactions.id,
    );
    await db
      .update(schema.transactions)
      .set({ transferPairId: leg.id })
      .where(eq(schema.transactions.id, transaction.id));
    transaction.transferPairId = leg.id;
  }

  // Post-commit notifications (best effort, never fail the create).
  try {
    if (type === "expense" && category_id) {
      await checkBudgetNotifications(category_id, sourceOwner);
    }
    if (type === "income") {
      await checkGoalNotifications(account_id, sourceOwner);
    }
    const accRows = await db
      .select({
        id: schema.accounts.id,
        name: schema.accounts.name,
        balance: schema.accounts.balance,
      })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, account_id), eq(schema.accounts.userId, sourceOwner)))
      .limit(1);
    if (accRows[0]) await notifyOverdrawn(accRows[0], sourceOwner);
    if (type === "transfer" && transfer_to_account_id && targetOwner !== null) {
      const tgtRows = await db
        .select({
          id: schema.accounts.id,
          name: schema.accounts.name,
          balance: schema.accounts.balance,
        })
        .from(schema.accounts)
        .where(
          and(
            eq(schema.accounts.id, transfer_to_account_id),
            eq(schema.accounts.userId, targetOwner),
          ),
        )
        .limit(1);
      if (tgtRows[0]) await notifyOverdrawn(tgtRows[0], targetOwner);
    }
  } catch (err) {
    console.warn(err, "Post-transaction checks failed");
  }

  return NextResponse.json(toSnakeKeys(transaction), { status: 201 });
}

async function checkBudgetNotifications(categoryId: number, ownerId: number): Promise<void> {
  const lang = await getUserLang(ownerId);
  const budgets = await db
    .select()
    .from(schema.budgets)
    .where(
      and(
        eq(schema.budgets.categoryId, categoryId),
        eq(schema.budgets.isActive, true),
        eq(schema.budgets.userId, ownerId),
      ),
    );
  if (budgets.length === 0) return;
  const categoryRows = await db
    .select({ name: schema.categories.name })
    .from(schema.categories)
    .where(eq(schema.categories.id, categoryId))
    .limit(1);
  const categoryName = categoryRows[0]?.name ?? "";
  for (const budget of budgets) {
    const { start, end } = periodBounds(budget.period);
    const spending = await db
      .select({ amount: schema.transactions.amount })
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.categoryId, categoryId),
          eq(schema.transactions.type, "expense"),
          eq(schema.transactions.userId, ownerId),
          gte(schema.transactions.date, start),
          // Stored dates compare lexicographically; `< end` is the SQL original.
          sql`${schema.transactions.date} < ${end}`,
        ),
      );
    const spent = spending.reduce((s, r) => s.plus(r.amount), new Decimal(0));
    const limit = new Decimal(budget.amount);
    const pct = limit.gt(0) ? spent.div(limit).toNumber() : 0;
    if (spent.gt(limit)) {
      await notify(ownerId, {
        type: "budget_exceeded",
        title: t("notifications.budget_exceeded", {}, lang),
        message: t(
          "notifications.budget_exceeded_body",
          { category: categoryName, amount: limit.toString() },
          lang,
        ),
        data: { entity_id: budget.id, url: "/budgets" },
        channels: ["bell", "push", "shoutrrr"],
        dedupeKey: `budget_exceeded:${budget.id}`,
      });
    } else if (pct >= 0.8 && pct < 1.0) {
      await notify(ownerId, {
        type: "budget_warning",
        title: t("notifications.budget_warning", {}, lang),
        message: t(
          "notifications.budget_warning_body",
          { category: categoryName, percent: Math.round(pct * 100) },
          lang,
        ),
        data: { entity_id: budget.id, url: "/budgets" },
        channels: ["bell", "push"],
        dedupeKey: `budget_warning:${budget.id}`,
      });
    }
  }
}

async function checkGoalNotifications(accountId: number, ownerId: number): Promise<void> {
  const lang = await getUserLang(ownerId);
  const goals = await db
    .select({
      id: schema.accounts.id,
      name: schema.accounts.name,
      balance: schema.accounts.balance,
      targetAmount: schema.accounts.targetAmount,
    })
    .from(schema.accounts)
    .where(
      and(
        eq(schema.accounts.id, accountId),
        eq(schema.accounts.type, "goal"),
        eq(schema.accounts.userId, ownerId),
      ),
    );
  for (const goal of goals) {
    if (!goal.targetAmount || new Decimal(goal.targetAmount).lte(0)) continue;
    const balance = new Decimal(goal.balance).toString();
    const target = new Decimal(goal.targetAmount).toString();
    if (!new Decimal(balance).gte(target)) continue;
    await notify(ownerId, {
      type: "goal_reached",
      title: t("notifications.goal_reached", {}, lang),
      message: t("notifications.goal_reached_body", { name: goal.name, balance, target }, lang),
      data: { entity_id: goal.id, url: `/accounts/${goal.id}` },
      channels: ["bell", "push", "shoutrrr"],
      dedupeKey: `goal_reached:${goal.id}`,
    });
  }
}
