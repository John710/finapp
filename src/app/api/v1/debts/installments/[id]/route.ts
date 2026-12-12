import Decimal from "decimal.js";
import { and, eq, ne } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, parseIdParam, resolveUser, storageNow } from "@/lib/auth-session";
import { isUniqueViolation } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { installmentView } from "@/lib/server/debt-payments";
import {
  parseInstallmentAmount,
  scheduleMatchesDebt,
  scheduleTotal,
} from "@/lib/server/debt-schedule";
import { lockInstallment } from "@/lib/server/debts";

function abortBody(key: string, lang: string, params: Record<string, string | number> = {}) {
  return { ...errorBody(`errors.${key}`, params, lang), code: key };
}

interface PatchBody {
  due_date?: string;
  amount?: string;
  note?: string | null;
}

/**
 * PATCH /api/v1/debts/installments/:id — edits one due installment. A new
 * amount must keep the schedule's sum equal to the debt amount (422); a new
 * date re-sorts the positions.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return NextResponse.json(abortBody("invalid_request", lang), { status: 400 });
  const body = (await request.json().catch(() => ({}))) as PatchBody;

  const locked = await lockInstallment(userId, id);
  if ("key" in locked && locked.key) {
    return NextResponse.json(abortBody(locked.key, lang), { status: locked.status });
  }
  if (!("debt" in locked)) {
    return NextResponse.json(abortBody("installment_not_found", lang), { status: 404 });
  }
  const { debt, installment } = locked;
  if (installment.status !== "due") {
    return NextResponse.json(abortBody("installment_not_due", lang), { status: 409 });
  }

  const patch: Partial<typeof schema.debtInstallments.$inferInsert> = {
    updatedAt: storageNow(),
  };
  if (body.due_date !== undefined) patch.dueDate = body.due_date;
  if (body.amount !== undefined) {
    const amount = parseInstallmentAmount(body.amount);
    if (!amount) {
      return NextResponse.json(abortBody("installments_invalid", lang), { status: 400 });
    }
    const others = await db
      .select({ amount: schema.debtInstallments.amount })
      .from(schema.debtInstallments)
      .where(
        and(
          eq(schema.debtInstallments.debtId, debt.id),
          ne(schema.debtInstallments.id, installment.id),
        ),
      );
    const rows = [...others, { amount: amount.toFixed() }];
    if (!scheduleMatchesDebt(rows, debt.amount)) {
      return NextResponse.json(
        abortBody("installments_sum_mismatch", lang, {
          sum: scheduleTotal(rows).toFixed(),
          amount: new Decimal(debt.amount).toFixed(),
          currency: debt.currency,
        }),
        { status: 422 },
      );
    }
    patch.amount = amount.toFixed();
  }
  if (body.note !== undefined) patch.note = body.note;
  if (Object.keys(patch).length <= 1) {
    return NextResponse.json(abortBody("no_fields_to_update", lang), { status: 400 });
  }

  try {
    await db
      .update(schema.debtInstallments)
      .set(patch)
      .where(eq(schema.debtInstallments.id, installment.id));
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(
        abortBody("installment_date_taken", lang, { date: body.due_date ?? "" }),
        { status: 409 },
      );
    }
    throw err;
  }

  if (body.due_date !== undefined && body.due_date !== String(installment.dueDate)) {
    // Positions follow the dates. Two steps: UNIQUE (debt_id, position) is
    // checked row by row, so the old numbers are moved out of the way first.
    const all = await db
      .select()
      .from(schema.debtInstallments)
      .where(eq(schema.debtInstallments.debtId, debt.id));
    for (const row of all) {
      await db
        .update(schema.debtInstallments)
        .set({ position: -row.position })
        .where(eq(schema.debtInstallments.id, row.id));
    }
    const sorted = [...all].sort((a, b) => {
      const da = a.id === installment.id ? (body.due_date as string) : String(a.dueDate);
      const dbd = String(b.dueDate);
      return da === dbd ? a.id - b.id : da.localeCompare(dbd);
    });
    for (let i = 0; i < sorted.length; i++) {
      const row = sorted[i];
      if (!row) continue;
      await db
        .update(schema.debtInstallments)
        .set({ position: i + 1 })
        .where(eq(schema.debtInstallments.id, row.id));
    }
  }

  const rows = await db
    .select()
    .from(schema.debtInstallments)
    .where(eq(schema.debtInstallments.id, installment.id))
    .limit(1);
  return NextResponse.json({ installment: installmentView(rows[0] as never) });
}
