import Decimal from "decimal.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning, updateReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { parseTransactionKindFields } from "@/lib/server/card-debt";
import { parseDate } from "@/lib/server/statement-amounts";
import {
  creditedTransferAmount,
  resolveTransferLeg,
  signedAmount,
  type TransactionRow,
} from "@/lib/server/transfers";
import { accountForWrite, canModifyTransaction } from "@/lib/server/visibility";
import { isUniqueViolation } from "@/lib/sql-errors";

async function adjustBalance(accountId: number, ownerId: number, delta: string): Promise<void> {
  await db
    .update(schema.accounts)
    .set({ balance: sql`${schema.accounts.balance} + ${delta}` })
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)));
}

interface UpdateBody {
  account_id?: number;
  category_id?: number | null;
  amount?: number;
  type?: string;
  date?: string;
  note?: string;
  transfer_to_account_id?: number | null;
  tags?: number[];
  operation_kind?: string;
  posting_date?: string | null;
  posting_status?: string;
}

/** PUT /api/v1/transactions/:id — full replace with balance/leg rewriting. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = Number((await params).id);
  const body = (await request.json().catch(() => ({}))) as UpdateBody;
  const { account_id, category_id, amount, type, date, note, transfer_to_account_id, tags } = body;
  const fail = (key: string, status: number) =>
    NextResponse.json(errorBody(key, {}, lang), { status });

  if (!Number.isInteger(id) || id < 1) return fail("errors.invalid_request", 400);
  if (
    amount !== undefined &&
    !(typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount <= 1e12)
  ) {
    return fail("errors.invalid_request", 400);
  }
  if (date !== undefined && parseDate(date, "YYYY-MM-DD") !== date) {
    return fail("errors.invalid_request", 400);
  }

  const oldRows = await db
    .select()
    .from(schema.transactions)
    .where(eq(schema.transactions.id, id))
    .limit(1);
  const old = oldRows[0];
  if (!old) return fail("errors.transaction_not_found", 404);

  if (!(await canModifyTransaction(userId, old))) return fail("errors.not_allowed", 403);
  const oldOwner = old.userId;

  if (old.transferPairId && old.type === "income") return fail("errors.transfer_leg_edit", 400);
  if (old.isSplit) return fail("errors.split_edit", 400);
  if (old.parentId) return fail("errors.split_child_edit", 400);

  const kindParsed = parseTransactionKindFields({
    operation_kind: body.operation_kind ?? old.operationKind ?? "regular",
    posting_date: body.posting_date !== undefined ? body.posting_date : (old.postingDate ?? null),
    posting_status: body.posting_status ?? old.postingStatus ?? "posted",
  });
  if (!kindParsed.ok) return fail("errors.invalid_request", 400);
  const newKind = kindParsed.data;
  if (type === "transfer" && newKind.postingStatus === "pending") {
    return fail("errors.invalid_request", 400);
  }

  if (type === "transfer") {
    if (!transfer_to_account_id) return fail("errors.transfer_target_required", 400);
    if (transfer_to_account_id === account_id) return fail("errors.transfer_target_same", 400);
  }

  const newAcc = await accountForWrite(userId, account_id as number);
  if (!newAcc) return fail("errors.account_not_found", 404);
  const newOwner = newAcc.ownerId;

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

  const oldTransfer = await resolveTransferLeg(userId, old);
  if ("forbidden" in oldTransfer) return fail("errors.not_allowed", 403);

  // The new credit is computed before anything is rewritten.
  let targetAmount: string | null = null;
  if (type === "transfer" && transfer_to_account_id) {
    const credit = await creditedTransferAmount(
      amount as number,
      account_id as number,
      transfer_to_account_id,
    );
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

  if (tags && tags.length > 0) {
    const tagRows = await db
      .select({ id: schema.tags.id })
      .from(schema.tags)
      .where(inArray(schema.tags.id, [...new Set(tags)]));
    if (tagRows.length !== new Set(tags).size) return fail("errors.invalid_tags", 400);
  }

  // Revert old balance effects — each leg on its OWN owner's row. The revert
  // negates the signed amount: adjustBalance only ever adds its delta. A
  // pending hold never touched the balance, so there is nothing to revert.
  if (old.postingStatus !== "pending") {
    await adjustBalance(
      old.accountId,
      oldOwner,
      new Decimal(signedAmount(old.amount, old.type)).negated().toFixed(),
    );
    if (oldTransfer.leg) {
      const leg = oldTransfer.leg;
      await adjustBalance(old.transferToAccountId as number, leg.userId, `-${leg.amount}`);
      await db.delete(schema.transactions).where(eq(schema.transactions.id, leg.id));
    }
  }

  let transaction: TransactionRow | undefined;
  try {
    transaction = await updateReturning(schema.transactions, schema.transactions.id, id, {
      accountId: account_id,
      categoryId: category_id ?? null,
      amount: String(amount),
      type: type as string,
      date: date as string,
      note: note ?? null,
      transferToAccountId: transfer_to_account_id ?? null,
      operationKind: newKind.operationKind,
      postingDate: newKind.postingDate ?? date,
      postingStatus: newKind.postingStatus,
      userId: newOwner,
      createdBy: userId,
      updatedAt: storageNow(),
    });
  } catch (err) {
    if (
      isUniqueViolation(err) &&
      String((err as Error).message).includes("transactions_recurring_occ_uniq")
    ) {
      return NextResponse.json(
        errorBody("errors.occurrence_date_taken", { date: date ?? "" }, lang),
        {
          status: 400,
        },
      );
    }
    throw err;
  }
  if (!transaction) return fail("errors.transaction_not_found", 404);

  await db.delete(schema.transactionTags).where(eq(schema.transactionTags.transactionId, id));
  if (tags && tags.length > 0) {
    await db
      .insert(schema.transactionTags)
      .values([...new Set(tags)].map((tagId) => ({ transactionId: transaction.id, tagId })));
  }

  if (newKind.postingStatus === "posted") {
    await adjustBalance(
      account_id as number,
      newOwner,
      signedAmount(amount as number, type as string),
    );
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
        date: date as string,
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

  return NextResponse.json(toSnakeKeys(transaction));
}

/** DELETE /api/v1/transactions/:id — reverts balance effects and the paired leg. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = Number((await params).id);
  const fail = (key: string, status: number) =>
    NextResponse.json(errorBody(key, {}, lang), { status });

  if (!Number.isInteger(id) || id < 1) return fail("errors.invalid_request", 400);

  const oldRows = await db
    .select()
    .from(schema.transactions)
    .where(eq(schema.transactions.id, id))
    .limit(1);
  const old = oldRows[0];
  if (!old) return fail("errors.transaction_not_found", 404);

  if (!(await canModifyTransaction(userId, old))) return fail("errors.not_allowed", 403);
  const oldOwner = old.userId;

  if (old.type === "income" && old.transferPairId) return fail("errors.transfer_leg_delete", 400);
  if (old.parentId) return fail("errors.split_child_delete", 400);

  const oldTransfer = await resolveTransferLeg(userId, old);
  if ("forbidden" in oldTransfer) return fail("errors.not_allowed", 403);

  if (old.postingStatus !== "pending") {
    await adjustBalance(
      old.accountId,
      oldOwner,
      new Decimal(signedAmount(old.amount, old.type)).negated().toFixed(),
    );
    if (oldTransfer.leg) {
      const leg = oldTransfer.leg;
      await adjustBalance(old.transferToAccountId as number, leg.userId, `-${leg.amount}`);
      await db.delete(schema.transactions).where(eq(schema.transactions.id, leg.id));
    }
  }

  await db.delete(schema.transactionTags).where(eq(schema.transactionTags.transactionId, id));
  await db.delete(schema.transactions).where(eq(schema.transactions.id, id));
  return new NextResponse(null, { status: 204 });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
