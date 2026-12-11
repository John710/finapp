import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { rateLimited } from "@/lib/rate-limit";
import {
  enrichRule,
  loadOccurrenceFlags,
  loadVisibleRules,
  serverTodayText,
} from "@/lib/server/recurring-rules";
import {
  frequencyToSchedule,
  initialNextDate,
  toLegacyFrequency,
} from "@/lib/server/recurring-schedule";

/** GET /api/v1/recurring — visible rules with status/projection fields. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  if (rateLimited(`recurring-list:${resolved.user.userId}`, 30)) {
    return jsonError("errors.too_many_requests", await getUserLang(resolved.user.userId), 429);
  }
  const rules = await loadVisibleRules(resolved.user.userId);
  const today = serverTodayText();
  const { paid, skipped } = await loadOccurrenceFlags(rules.map((r) => r.id as number));
  return NextResponse.json(
    rules.map((rule) =>
      toSnakeKeys(
        enrichRule(
          rule,
          today,
          paid.get(rule.id as number) ?? new Set(),
          skipped.get(rule.id as number) ?? new Set(),
        ),
      ),
    ),
  );
}

interface CreateBody {
  account_id?: number;
  category_id?: number | null;
  amount?: number;
  currency?: string;
  type?: string;
  frequency?: string;
  interval_unit?: string;
  interval_value?: number;
  billing_anchor_day?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  cancellation_date?: string | null;
  auto_renew?: boolean;
  payment_limit?: number | null;
  notify_days_before?: number;
  next_date?: string;
  note?: string;
}

function dayPart(dateStr: string): number {
  return Number(dateStr.slice(8, 10));
}

/** POST /api/v1/recurring — creates a rule (currency must match the account's). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as CreateBody;

  const accounts = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.id, body.account_id ?? 0))
    .limit(1);
  const account = accounts[0];
  if (!account || account.userId !== userId) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  if (body.currency != null && body.currency !== account.currency) {
    return NextResponse.json(
      errorBody("errors.rule_currency_mismatch", { currency: account.currency }, lang),
      { status: 400 },
    );
  }
  if (body.category_id) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, body.category_id))
      .limit(1);
    if (cats.length === 0) return jsonError("errors.category_not_found", lang, 404);
  }

  const legacy = body.frequency ? frequencyToSchedule(body.frequency) : null;
  const unit = body.interval_unit ?? legacy?.unit ?? "month";
  const value = body.interval_value ?? legacy?.value ?? 1;
  const today = serverTodayText();
  const startDate = body.start_date ?? body.next_date ?? today;
  const rule = {
    interval_unit: unit,
    interval_value: value,
    billing_anchor_day: body.billing_anchor_day ?? (startDate ? dayPart(startDate) : null),
    start_date: startDate,
    end_date: body.end_date ?? null,
    cancellation_date: body.cancellation_date ?? null,
    auto_renew: body.auto_renew !== false,
    payment_limit: body.payment_limit ?? null,
    is_active: true,
  };
  const nextDate = body.next_date ?? initialNextDate(rule, today);
  if (!nextDate) {
    return jsonError("errors.schedule_never_occurs", lang, 400);
  }

  const created = await insertReturning(
    schema.recurringRules,
    {
      userId,
      accountId: body.account_id as number,
      categoryId: body.category_id ?? null,
      amount: String(body.amount),
      currency: account.currency,
      type: body.type as string,
      frequency: toLegacyFrequency(unit, value),
      nextDate,
      note: body.note ?? null,
      intervalUnit: unit,
      intervalValue: value,
      billingAnchorDay: rule.billing_anchor_day,
      startDate,
      endDate: rule.end_date,
      cancellationDate: rule.cancellation_date,
      autoRenew: rule.auto_renew,
      paymentLimit: rule.payment_limit,
      notifyDaysBefore: body.notify_days_before ?? 0,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.recurringRules.id,
  );

  await db.insert(schema.recurringHistory).values({
    ruleId: created.id,
    userId,
    eventType: "created",
    oldValue: null,
    newValue: {
      amount: created.amount,
      currency: created.currency,
      type: created.type,
      interval_unit: unit,
      interval_value: value,
      billing_anchor_day: rule.billing_anchor_day,
      start_date: created.startDate,
      next_date: created.nextDate,
    },
    effectiveDate: created.startDate,
    createdAt: storageNow(),
  });

  return NextResponse.json(toSnakeKeys(created), { status: 201 });
}
