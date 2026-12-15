import Decimal from "decimal.js";
import { asc, eq } from "drizzle-orm";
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
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { getDebtWithAccess } from "@/lib/server/debt-payments";
import { currencyDigits } from "@/lib/server/debt-schedule";
import {
  generateLoanSchedule,
  type LoanScheduleRow,
  recalculateAfterEarlyRepayment,
} from "@/lib/server/loan-schedule";
import { isRealDateStr } from "@/lib/server/recurring-schedule";

type Params = { params: Promise<{ id: string }> };

interface EarlyBody {
  date?: unknown;
  amount?: unknown;
  mode?: unknown;
  apply?: unknown;
  paid_through_position?: unknown;
}

function parseAmount(value: unknown): Decimal | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? new Decimal(value) : null;
  }
  if (typeof value === "string" && /^\d{1,12}(\.\d+)?$/.test(value.trim())) {
    return new Decimal(value.trim());
  }
  return null;
}

/**
 * POST /api/v1/debts/:id/loan-schedule/early-repayment — recalculate the
 * remaining schedule after an extra repayment. Preview by default; with
 * {apply:true} the future rows are replaced in storage.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  const canEdit = access.access === "edit";

  const body = (await request.json().catch(() => ({}))) as EarlyBody;
  const amount = parseAmount(body.amount);
  const modeOk = body.mode === "reduce_term" || body.mode === "reduce_payment";
  if (!isRealDateStr(body.date) || amount === null || amount.lte(0) || !modeOk) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  const wantApply = body.apply === true;
  if (wantApply && !canEdit) return jsonError("errors.not_allowed", lang, 403);

  const termRows = await db
    .select()
    .from(schema.loanTerms)
    .where(eq(schema.loanTerms.debtId, debtId))
    .limit(1);
  const terms = termRows[0];
  if (!terms) return jsonError("errors.loan_terms_not_found", lang, 404);

  const stored = await db
    .select()
    .from(schema.loanScheduleRows)
    .where(eq(schema.loanScheduleRows.debtId, debtId))
    .orderBy(asc(schema.loanScheduleRows.position));
  let schedule: LoanScheduleRow[];
  if (stored.length > 0) {
    schedule = stored.map((row) => ({
      position: row.position,
      dueDate: String(row.dueDate),
      amount: String(row.amount),
      principalPart: String(row.principalPart),
      interestPart: String(row.interestPart),
      balanceAfter: String(row.balanceAfter),
    }));
  } else {
    const generated = generateLoanSchedule({
      principal: String(access.debt.amount),
      annualRateBps: terms.annualRateBps,
      termMonths: terms.termMonths,
      paymentType: terms.paymentType,
      startDate: String(terms.startDate),
      firstPaymentDate: String(terms.firstPaymentDate),
      contractPayment: terms.contractPayment === null ? null : String(terms.contractPayment),
      dayCount: terms.dayCount,
      rounding: terms.rounding,
      digits: currencyDigits(access.debt.currency),
    });
    if (!generated.ok) {
      return NextResponse.json(errorBody(generated.error, {}, lang), { status: 409 });
    }
    schedule = generated.rows;
  }

  let paidThroughPosition: number;
  if (
    typeof body.paid_through_position === "number" &&
    Number.isInteger(body.paid_through_position) &&
    body.paid_through_position >= 1
  ) {
    paidThroughPosition = body.paid_through_position;
  } else {
    const due = schedule.filter((row) => row.dueDate <= (body.date as string));
    paidThroughPosition = due.length > 0 ? due[due.length - 1].position : 0;
  }
  if (paidThroughPosition < 1 || !schedule.some((row) => row.position === paidThroughPosition)) {
    return jsonError("errors.invalid_request", lang, 400);
  }

  const result = recalculateAfterEarlyRepayment({
    terms: {
      principal: String(access.debt.amount),
      annualRateBps: terms.annualRateBps,
      termMonths: terms.termMonths,
      paymentType: terms.paymentType,
      startDate: String(terms.startDate),
      firstPaymentDate: String(terms.firstPaymentDate),
      contractPayment: terms.contractPayment === null ? null : String(terms.contractPayment),
      dayCount: terms.dayCount,
      rounding: terms.rounding,
      digits: currencyDigits(access.debt.currency),
    },
    schedule,
    paidThroughPosition,
    earlyDate: body.date,
    extraAmount: amount.toFixed(),
    mode: body.mode as "reduce_term" | "reduce_payment",
  });
  if (!result.ok) {
    const status = result.error === "errors.early_repayment_too_small" ? 409 : 400;
    return NextResponse.json(errorBody(result.error, {}, lang), { status });
  }

  if (wantApply) {
    const past = schedule.filter((row) => row.position <= paidThroughPosition);
    const combined = [...past, ...result.rows];
    await db.delete(schema.loanScheduleRows).where(eq(schema.loanScheduleRows.debtId, debtId));
    const now = storageNow();
    for (const row of combined) {
      await db.insert(schema.loanScheduleRows).values({
        debtId,
        userId: access.debt.userId,
        loanTermId: terms.id,
        position: row.position,
        dueDate: row.dueDate,
        amount: row.amount,
        principalPart: row.principalPart,
        interestPart: row.interestPart,
        balanceAfter: row.balanceAfter,
        updatedAt: now,
      });
    }
  }

  return NextResponse.json(
    toSnakeKeys({
      applied: wantApply,
      paidThroughPosition,
      interestPaid: result.interestPaid ?? null,
      principalPaid: result.principalPaid ?? null,
      rows: result.rows,
    }),
  );
}
