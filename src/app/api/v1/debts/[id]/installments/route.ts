import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { getDebtWithAccess } from "@/lib/server/debt-payments";
import {
  currencyDigits,
  MAX_INSTALLMENTS,
  normalizeSchedule,
  splitSchedule,
} from "@/lib/server/debt-schedule";
import { installmentCounts, replaceSchedule, scheduleError } from "@/lib/server/debts";

interface InstallmentsBody {
  rows?: { due_date?: string; amount?: string }[];
  split?: {
    count?: number;
    start_date?: string;
    unit?: string;
    value?: number;
  };
}

/**
 * PUT /api/v1/debts/:id/installments — replaces the whole schedule: either
 * hand-entered `rows`, or `split` into equal parts. Only while every
 * installment is still due; the rows must add up to the debt amount exactly.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as InstallmentsBody;

  const access = await getDebtWithAccess(userId, id);
  if (!access || access.access === "none") return jsonError("errors.debt_not_found", lang, 404);
  if (access.access !== "edit") return jsonError("errors.not_allowed", lang, 403);
  const debt = access.debt;

  if ((body.rows?.length ?? 0) > MAX_INSTALLMENTS) {
    return NextResponse.json(
      { ...errorBody("errors.installments_invalid", {}, lang), code: "installments_invalid" },
      { status: 400 },
    );
  }

  const schedule = body.split
    ? splitSchedule(
        debt.amount,
        body.split.count ?? 0,
        body.split.start_date ?? "",
        {
          unit: body.split.unit,
          value: body.split.value,
        },
        currencyDigits(debt.currency),
      )
    : normalizeSchedule(body.rows ?? []);
  const invalid = scheduleError(schedule, debt.amount, debt.currency);
  if (invalid) {
    return NextResponse.json(
      { ...errorBody(`errors.${invalid[1]}`, invalid[2], lang), code: invalid[1] },
      { status: invalid[0] },
    );
  }
  if ((await installmentCounts(id)).settled > 0) {
    return NextResponse.json(
      { ...errorBody("errors.installments_locked", {}, lang), code: "installments_locked" },
      { status: 409 },
    );
  }

  const installments = await replaceSchedule(id, debt.userId, schedule.ok ? schedule.rows : []);
  return NextResponse.json({ debt_id: id, installments });
}
