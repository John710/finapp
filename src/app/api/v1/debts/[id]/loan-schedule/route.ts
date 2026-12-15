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
import { generateLoanSchedule, type LoanScheduleRow } from "@/lib/server/loan-schedule";

type Params = { params: Promise<{ id: string }> };
type TermsRow = typeof schema.loanTerms.$inferSelect;
type DebtRow = typeof schema.debts.$inferSelect;

function generate(debt: DebtRow, terms: TermsRow) {
  return generateLoanSchedule({
    principal: String(debt.amount),
    annualRateBps: terms.annualRateBps,
    termMonths: terms.termMonths,
    paymentType: terms.paymentType,
    startDate: String(terms.startDate),
    firstPaymentDate: String(terms.firstPaymentDate),
    contractPayment: terms.contractPayment === null ? null : String(terms.contractPayment),
    dayCount: terms.dayCount,
    rounding: terms.rounding,
    digits: currencyDigits(debt.currency),
  });
}

function totalsOf(rows: LoanScheduleRow[]) {
  const sum = (pick: (row: LoanScheduleRow) => string) =>
    rows.reduce(
      (total, row) => total.plus(row[pick(row) as keyof LoanScheduleRow] as string),
      new Decimal(0),
    );
  return {
    totalPayments: sum((row) => row.amount).toFixed(),
    totalPrincipal: sum((row) => row.principalPart).toFixed(),
    totalInterest: sum((row) => row.interestPart).toFixed(),
  };
}

async function findTerms(debtId: number) {
  const rows = await db
    .select()
    .from(schema.loanTerms)
    .where(eq(schema.loanTerms.debtId, debtId))
    .limit(1);
  return rows[0];
}

async function storedRows(debtId: number) {
  return db
    .select()
    .from(schema.loanScheduleRows)
    .where(eq(schema.loanScheduleRows.debtId, debtId))
    .orderBy(asc(schema.loanScheduleRows.position));
}

async function replaceRows(debt: DebtRow, terms: TermsRow, rows: LoanScheduleRow[]) {
  await db.delete(schema.loanScheduleRows).where(eq(schema.loanScheduleRows.debtId, debt.id));
  const now = storageNow();
  for (const row of rows) {
    await db.insert(schema.loanScheduleRows).values({
      debtId: debt.id,
      userId: debt.userId,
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

/**
 * GET /api/v1/debts/:id/loan-schedule — the stored schedule, or a generated
 * projection from the terms when nothing has been stored yet.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  const terms = await findTerms(debtId);
  if (!terms) return jsonError("errors.loan_terms_not_found", lang, 404);

  const stored = await storedRows(debtId);
  if (stored.length > 0) {
    const rows: LoanScheduleRow[] = stored.map((row) => ({
      position: row.position,
      dueDate: String(row.dueDate),
      amount: String(row.amount),
      principalPart: String(row.principalPart),
      interestPart: String(row.interestPart),
      balanceAfter: String(row.balanceAfter),
    }));
    return NextResponse.json(toSnakeKeys({ source: "stored", rows, ...totalsOf(rows) }));
  }
  const generated = generate(access.debt, terms);
  if (!generated.ok) {
    return NextResponse.json(errorBody(generated.error, {}, lang), { status: 409 });
  }
  return NextResponse.json(
    toSnakeKeys({ source: "projection", rows: generated.rows, ...totalsOf(generated.rows) }),
  );
}

/**
 * POST /api/v1/debts/:id/loan-schedule — generate from terms. With
 * {apply:true} the rows are stored (replacing any previous schedule);
 * otherwise this is a preview only.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const debtId = parseIdParam((await params).id);
  if (debtId === null) return jsonError("errors.invalid_request", lang, 400);
  const access = await getDebtWithAccess(resolved.user.userId, debtId);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  const apply = access.access === "edit";
  const terms = await findTerms(debtId);
  if (!terms) return jsonError("errors.loan_terms_not_found", lang, 404);
  const body = (await request.json().catch(() => ({}))) as { apply?: unknown };
  const wantApply = body.apply === true;
  if (wantApply && !apply) return jsonError("errors.not_allowed", lang, 403);

  const generated = generate(access.debt, terms);
  if (!generated.ok) {
    return NextResponse.json(errorBody(generated.error, {}, lang), { status: 409 });
  }
  if (wantApply) await replaceRows(access.debt, terms, generated.rows);
  return NextResponse.json(
    toSnakeKeys({
      source: wantApply ? "stored" : "projection",
      applied: wantApply,
      rows: generated.rows,
      ...totalsOf(generated.rows),
    }),
    { status: wantApply ? 201 : 200 },
  );
}
