import Decimal from "decimal.js";
import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  jsonError,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { loadRates } from "@/lib/server/currency";
import {
  bookingType,
  convertForAccount,
  findPaymentTransactions,
  getDebtCategoryId,
  reverseTransaction,
  signOf,
} from "@/lib/server/debt-payments";
import { normalizeSchedule } from "@/lib/server/debt-schedule";
import {
  bookDebtCreation,
  bookingEditedByHand,
  debtBookingChanged,
  findDebtBooking,
  installmentCounts,
  replaceSchedule,
  scheduleError,
} from "@/lib/server/debts";
import { accountForWrite, canModifyTransaction } from "@/lib/server/visibility";

function abortBody(key: string, lang: string, params: Record<string, string | number> = {}) {
  return { ...errorBody(`errors.${key}`, params, lang), code: key };
}

interface DebtBody {
  name?: string;
  counterparty?: string;
  amount?: number;
  currency?: string;
  type?: string;
  due_date?: string;
  description?: string;
  status?: string;
  account_id?: number | null;
  installments?: { rows?: { due_date?: string; amount?: string }[] };
}

/**
 * PUT /api/v1/debts/:id — the amount/currency/type/account were booked when
 * the debt was created: without payments an edit moves that booking along;
 * with payments those fields are settled history (409). The installment
 * schedule changes with them in the same write.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });
  const body = (await request.json().catch(() => ({}))) as DebtBody;
  const { name, counterparty, amount, type, due_date, description, status } = body;

  const oldRows = await db
    .select()
    .from(schema.debts)
    .where(and(eq(schema.debts.id, id), eq(schema.debts.userId, userId)))
    .limit(1);
  const old = oldRows[0];
  if (!old) return jsonError("errors.debt_not_found", lang, 404);

  const next = {
    amount: amount as number,
    type: type as string,
    currency: body.currency ?? old.currency,
    account_id: body.account_id === undefined ? old.accountId : body.account_id,
  };
  const bookingChanged = debtBookingChanged(old, next);

  const schedule = body.installments ? normalizeSchedule(body.installments.rows ?? []) : null;
  if (schedule) {
    const invalid = scheduleError(schedule, amount as number, next.currency);
    if (invalid) {
      return NextResponse.json(abortBody(invalid[1], lang, invalid[2]), { status: invalid[0] });
    }
  }
  const sizeChanged =
    !new Decimal(old.amount).eq(new Decimal(amount as number)) || old.currency !== next.currency;
  if (schedule || sizeChanged) {
    const counts = await installmentCounts(id);
    if (counts.settled > 0) {
      return NextResponse.json(abortBody("installments_locked", lang), { status: 409 });
    }
    if (!schedule && counts.total > 0) {
      return NextResponse.json(abortBody("installments_need_update", lang), { status: 409 });
    }
  }

  let account: { id: number; ownerId: number; currency: string } | null = null;
  let txAmount: Decimal | null = null;
  if (bookingChanged) {
    const payments = await db
      .select({ id: schema.debtPayments.id })
      .from(schema.debtPayments)
      .where(eq(schema.debtPayments.debtId, id))
      .limit(1);
    if (payments.length > 0) return jsonError("errors.debt_has_payments", lang, 409);
    if (next.account_id) {
      const found = await accountForWrite(userId, next.account_id);
      if (!found) return jsonError("errors.account_not_found", lang, 404);
      account = found;
      const rates = await loadRates();
      txAmount = convertForAccount(amount as number, next.currency, account.currency, rates);
      if (txAmount === null) {
        return NextResponse.json(
          errorBody(
            "errors.exchange_rate_missing",
            { from: next.currency, to: account.currency },
            lang,
          ),
          { status: 400 },
        );
      }
    }
  }

  const booking =
    old.accountId && (bookingChanged || name !== old.name) ? await findDebtBooking(id) : null;

  const adjust = async (accountId: number, ownerId: number, delta: Decimal) => {
    const rows = await db
      .select({ balance: schema.accounts.balance })
      .from(schema.accounts)
      .where(eq(schema.accounts.id, accountId))
      .limit(1);
    const balance = new Decimal(rows[0]?.balance ?? 0).plus(delta);
    await db
      .update(schema.accounts)
      .set({ balance: balance.toFixed() })
      .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)));
  };

  if (bookingChanged && booking) {
    await adjust(
      booking.accountId,
      booking.userId,
      new Decimal(booking.amount).times(signOf(booking.type)).negated(),
    );
    if (account && txAmount) {
      const txType = bookingType(type as string);
      const categoryId = await getDebtCategoryId(txType, userId);
      await db
        .update(schema.transactions)
        .set({
          accountId: account.id,
          userId: account.ownerId,
          amount: txAmount.toFixed(),
          type: txType,
          categoryId,
          note: `debt_created:${name}`,
          updatedAt: storageNow(),
        })
        .where(eq(schema.transactions.id, booking.id));
      await adjust(account.id, account.ownerId, txAmount.times(signOf(txType)));
    } else {
      await db.delete(schema.transactions).where(eq(schema.transactions.id, booking.id));
    }
  } else if (bookingChanged && account && !old.accountId && txAmount) {
    await bookDebtCreation({ debt: old, account, amount: txAmount, userId });
  } else if (!bookingChanged && booking) {
    await db
      .update(schema.transactions)
      .set({ note: `debt_created:${name}`, updatedAt: storageNow() })
      .where(eq(schema.transactions.id, booking.id));
  }

  const patch: Partial<typeof schema.debts.$inferInsert> = {
    name: name as string,
    counterparty: counterparty as string,
    amount: String(amount),
    currency: next.currency,
    type: type as string,
    dueDate: due_date || null,
    description: description || null,
    accountId: next.account_id,
    updatedAt: storageNow(),
  };
  if (status !== undefined) patch.status = status;
  // A status the owner sets by hand is theirs: auto_paid only survives
  // while the status stays as it was.
  patch.autoPaid = old.autoPaid && (status ?? old.status) === old.status;

  const updated = await updateReturning(
    schema.debts,
    schema.debts.id,
    id,
    patch,
    eq(schema.debts.userId, userId),
  );
  if (!updated) return jsonError("errors.debt_not_found", lang, 404);

  const saved = schedule
    ? await replaceSchedule(id, userId, schedule.ok ? schedule.rows : [])
    : null;
  return NextResponse.json(
    schedule
      ? { ...(toSnakeKeys(updated) as Record<string, unknown>), installments: saved }
      : toSnakeKeys(updated),
  );
}

/**
 * DELETE /api/v1/debts/:id — owner only. The money the debt moved goes with
 * it: untouched booking/payment transactions are reversed and deleted;
 * hand-edited or unwritable ones are kept and reported.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });

  const debtRows = await db
    .select()
    .from(schema.debts)
    .where(and(eq(schema.debts.id, id), eq(schema.debts.userId, userId)))
    .limit(1);
  const debt = debtRows[0];
  if (!debt) return jsonError("errors.debt_not_found", lang, 404);

  const reversed: number[] = [];
  const kept: number[] = [];
  const unmatched: { id: number; amount: string; currency: string }[] = [];

  const candidates: {
    tx: Awaited<ReturnType<typeof findDebtBooking>> & { id: number };
    untouched: boolean;
  }[] = [];
  const booking = debt.accountId ? await findDebtBooking(id) : null;
  if (booking) {
    candidates.push({ tx: booking as never, untouched: !bookingEditedByHand(booking, debt) });
  }
  const paymentRows = await db
    .select()
    .from(schema.debtPayments)
    .where(eq(schema.debtPayments.debtId, id));
  const bookedPayments = paymentRows.filter((p) => p.accountId !== null);
  const txs = await findPaymentTransactions(bookedPayments.map((p) => p.id));
  for (const [paymentId, tx] of txs) {
    candidates.push({ tx: tx as never, untouched: tx.untouched });
    void paymentId;
  }
  for (const p of bookedPayments) {
    if (!txs.has(p.id)) {
      unmatched.push({ id: p.id, amount: p.amount, currency: p.currency });
    }
  }

  for (const { tx, untouched } of candidates) {
    const fullTx = await db
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.id, tx.id))
      .limit(1);
    const row = fullTx[0];
    if (row && untouched && (await canModifyTransaction(userId, row))) {
      await reverseTransaction(row);
      reversed.push(tx.id);
    } else {
      kept.push(tx.id);
    }
  }

  await db.delete(schema.debts).where(eq(schema.debts.id, id));
  await db
    .delete(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "debt"),
        eq(schema.entityShares.entityId, id),
        eq(schema.entityShares.ownerId, userId),
      ),
    );

  if (kept.length || unmatched.length) {
    console.info(
      {
        debtId: id,
        keptTransactions: kept,
        unmatchedPayments: unmatched.map((p) => p.id),
      },
      "Debt deleted; transactions edited by hand or not writable were kept",
    );
  }
  return NextResponse.json({
    success: true,
    reversed_transactions: reversed,
    kept_transactions: kept,
    unmatched_payments: unmatched,
  });
}

/** PATCH is the same partial update; PUT stays for one release (as with recurring rules). */
export const PATCH = PUT;
