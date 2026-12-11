import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { convertAmountDecimal, loadRates } from "@/lib/server/currency";
import {
  debtCovered,
  findPaymentTransactions,
  installmentView,
  notifyDebtPaid,
  paidInDebtCurrency,
  recordDebtPayment,
  reverseTransaction,
} from "@/lib/server/debt-payments";
import { lockInstallment } from "@/lib/server/debts";
import { canModifyTransaction } from "@/lib/server/visibility";

function abortBody(key: string, lang: string, params: Record<string, string | number> = {}) {
  return { ...errorBody(`errors.${key}`, params, lang), code: key };
}

interface PayBody {
  account_id?: number | null;
  currency?: string;
}

/** POST /api/v1/debts/installments/:id/pay — pays one installment. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const installmentId = parseIdParam((await params).id);
  if (installmentId === null)
    return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });
  const body = (await request.json().catch(() => ({}))) as PayBody;

  const locked = await lockInstallment(userId, installmentId);
  if ("key" in locked && locked.key) {
    return NextResponse.json(abortBody(locked.key, lang), { status: locked.status });
  }
  if (!("debt" in locked)) {
    return NextResponse.json(abortBody("installment_not_found", lang), { status: 404 });
  }
  const { debt, installment } = locked;
  if (installment.status === "paid") {
    return NextResponse.json(abortBody("already_paid", lang), { status: 409 });
  }

  const rates = await loadRates();
  const debtCurrency = debt.currency || "USD";
  const paymentCurrency = body.currency || debtCurrency;
  const amount = convertAmountDecimal(installment.amount, debtCurrency, paymentCurrency, rates);
  if (amount === null) {
    return NextResponse.json(
      abortBody("exchange_rate_missing", lang, { from: debtCurrency, to: paymentCurrency }),
      { status: 400 },
    );
  }

  const recorded = await recordDebtPayment({
    debt,
    userId,
    amount: amount.toFixed(),
    currency: paymentCurrency,
    note: installment.note,
    accountId: body.account_id === undefined ? debt.accountId : body.account_id,
    installmentId: installment.id,
    rates,
    log: console,
  });
  if ("error" in recorded && recorded.error) {
    return NextResponse.json(abortBody(recorded.error, lang, recorded.params ?? {}), {
      status: recorded.error === "account_not_found" ? 404 : 400,
    });
  }

  const updated = await updateReturning(
    schema.debtInstallments,
    schema.debtInstallments.id,
    installment.id,
    {
      status: "paid",
      paidOn: storageNow().slice(0, 10),
      updatedAt: storageNow(),
    },
  );

  if (recorded.fullyPaid) await notifyDebtPaid(debt);

  return NextResponse.json(
    {
      installment: installmentView(updated as never),
      payment: toSnakeKeys(recorded.payment),
      transaction: recorded.transaction ? toSnakeKeys(recorded.transaction) : null,
    },
    { status: 201 },
  );
}

/** DELETE /api/v1/debts/installments/:id/pay — undoes an installment payment. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const installmentId = parseIdParam((await params).id);
  if (installmentId === null)
    return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });

  const locked = await lockInstallment(userId, installmentId);
  if ("key" in locked && locked.key) {
    return NextResponse.json(abortBody(locked.key, lang), { status: locked.status });
  }
  if (!("debt" in locked)) {
    return NextResponse.json(abortBody("installment_not_found", lang), { status: 404 });
  }
  const { debt, installment } = locked;
  if (installment.status !== "paid") {
    return NextResponse.json(abortBody("installment_not_paid", lang), { status: 409 });
  }

  const payments = await db
    .select()
    .from(schema.debtPayments)
    .where(eq(schema.debtPayments.installmentId, installment.id));
  const mine = payments.filter((p) => p.debtId === debt.id);
  const booked = mine.filter((p) => p.accountId !== null);
  const txs = await findPaymentTransactions(booked.map((p) => p.id));

  for (const tx of txs.values()) {
    if (!tx.untouched) {
      return NextResponse.json(abortBody("payment_edited", lang), { status: 409 });
    }
    if (!(await canModifyTransaction(userId, tx))) {
      return NextResponse.json(abortBody("not_allowed", lang), { status: 403 });
    }
  }

  const reversedIds: number[] = [];
  for (const tx of txs.values()) {
    await reverseTransaction(tx);
    reversedIds.push(tx.id);
  }
  const paymentIds = mine.map((p) => p.id);
  if (paymentIds.length > 0) {
    await db
      .delete(schema.debtPayments)
      .where(eq(schema.debtPayments.installmentId, installment.id));
  }

  const updated = await updateReturning(
    schema.debtInstallments,
    schema.debtInstallments.id,
    installment.id,
    {
      status: "due",
      paidOn: null,
      updatedAt: storageNow(),
    },
  );

  // The automatic 'paid' status follows the payments back; one the owner set
  // by hand (auto_paid false) stays.
  if (debt.status === "paid" && debt.autoPaid) {
    const rates = await loadRates();
    const left = await db
      .select()
      .from(schema.debtPayments)
      .where(eq(schema.debtPayments.debtId, debt.id));
    const paid = paidInDebtCurrency(left, debt.currency || "USD", rates);
    if (!debtCovered(paid, debt.amount, debt.currency)) {
      await db
        .update(schema.debts)
        .set({ status: "active", autoPaid: false, updatedAt: storageNow() })
        .where(eq(schema.debts.id, debt.id));
    }
  }

  return NextResponse.json({
    installment: installmentView(updated as never),
    removed_payments: paymentIds,
    reversed_transactions: reversedIds,
  });
}
