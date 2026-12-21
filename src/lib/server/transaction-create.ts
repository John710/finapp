import Decimal from "decimal.js";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db, dialect } from "@/db/index";
import { schema } from "@/db/schema";
import * as mysqlSchema from "@/db/schema-mysql/index";
import * as pgSchema from "@/db/schema-pg/index";
import { errorBody, t } from "@/lib/i18n-server";
import { parseTransactionKindFields } from "@/lib/server/card-debt";
import { notify } from "@/lib/server/notify";
import { applyRulesToTransaction } from "@/lib/server/rule-service";
import { parseDate } from "@/lib/server/statement-amounts";
import { creditedTransferAmount, signedAmount } from "@/lib/server/transfers";
import { accountForWrite } from "@/lib/server/visibility";
import { getUserLang, storageNow, toSnakeKeys } from "@/lib/session";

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

/** Inserts a posted transaction and changes the account balance in one database transaction. */
async function insertTransaction(
  values: typeof schema.transactions.$inferInsert,
  delta: string | null,
): Promise<TxRow> {
  if (delta === null) return insertReturning(schema.transactions, values, schema.transactions.id);
  const account = and(
    eq(schema.accounts.id, values.accountId),
    eq(schema.accounts.userId, values.userId),
  );
  const balance = { balance: sql`${schema.accounts.balance} + ${delta}` };
  if (dialect === "sqlite") {
    return db.transaction((tx) => {
      const row = tx.insert(schema.transactions).values(values).returning().get();
      tx.update(schema.accounts).set(balance).where(account).run();
      return row;
    });
  }
  if (dialect === "pg") {
    const postgres = db as unknown as NodePgDatabase<typeof pgSchema>;
    const { accounts, transactions } = pgSchema;
    return postgres.transaction(async (tx) => {
      const [row] = await tx.insert(transactions).values(values).returning();
      await tx
        .update(accounts)
        .set({ balance: sql`${accounts.balance} + ${delta}` })
        .where(and(eq(accounts.id, values.accountId), eq(accounts.userId, values.userId)));
      return row;
    });
  }
  const mysql = db as unknown as MySql2Database<typeof mysqlSchema>;
  const { accounts, transactions } = mysqlSchema;
  return mysql.transaction(async (tx) => {
    const [inserted] = await tx.insert(transactions).values(values).$returningId();
    const [row] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, inserted.id))
      .limit(1);
    if (!row) throw new Error("Transaction insert did not return a row");
    await tx
      .update(accounts)
      .set({ balance: sql`${accounts.balance} + ${delta}` })
      .where(and(eq(accounts.id, values.accountId), eq(accounts.userId, values.userId)));
    return row;
  });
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

/** Creates and books a transaction for the authenticated actor. */
export async function createTransaction(userId: number, body: CreateBody) {
  const lang = await getUserLang(userId);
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

  if (
    account_id === undefined ||
    amount === undefined ||
    (type !== "income" && type !== "expense" && type !== "transfer") ||
    !date
  ) {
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

  const transaction = await insertTransaction(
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
    kind.postingStatus === "posted" ? signedAmount(amount, type) : null,
  );

  if (finalTags && finalTags.length > 0) {
    await db
      .insert(schema.transactionTags)
      .values([...new Set(finalTags)].map((tagId) => ({ transactionId: transaction.id, tagId })));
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
