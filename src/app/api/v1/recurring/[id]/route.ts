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
import { deleteReturning, updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { loadRule, serverTodayText } from "@/lib/server/recurring-rules";
import {
  frequencyToSchedule,
  initialNextDate,
  PATCHABLE_COLUMNS,
  toLegacyFrequency,
} from "@/lib/server/recurring-schedule";

const SCHEDULE_COLUMNS = new Set([
  "interval_unit",
  "interval_value",
  "billing_anchor_day",
  "start_date",
  "end_date",
  "cancellation_date",
  "auto_renew",
  "payment_limit",
]);

type RuleInsert = typeof schema.recurringRules.$inferInsert;

function pick(row: Record<string, unknown>, columns: Iterable<string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const column of columns) {
    if (column in row) out[column] = row[column] ?? null;
  }
  return out;
}

interface UpdateBody {
  account_id?: number;
  category_id?: number | null;
  amount?: number;
  currency?: string;
  type?: string;
  note?: string | null;
  is_active?: boolean;
  interval_unit?: string;
  interval_value?: number;
  billing_anchor_day?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  cancellation_date?: string | null;
  auto_renew?: boolean;
  payment_limit?: number | null;
  notify_days_before?: number;
  frequency?: string;
  next_date?: string;
}

async function applyRuleUpdate(
  request: NextRequest,
  id: number | null,
  opts: { deprecated?: boolean } = {},
): Promise<NextResponse> {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as UpdateBody & Record<string, unknown>;

  const rule = await loadRule(userId, id);
  if (!rule) return jsonError("errors.rule_not_found", lang, 404);
  if (rule.user_id !== userId) return jsonError("errors.rule_not_editable", lang, 403);

  const changed: Record<string, unknown> = {};
  for (const column of PATCHABLE_COLUMNS) {
    if (body[column] !== undefined) changed[column] = body[column];
  }
  if (Object.keys(changed).length === 0 && !opts.deprecated) {
    return jsonError("errors.no_fields_to_update", lang, 400);
  }

  // Only a request that touches the account or the currency is held to the
  // match, so pausing or renaming a rule saved before the check keeps working.
  if (body.account_id !== undefined || body.currency !== undefined) {
    const accounts = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.id, (body.account_id ?? rule.account_id) as number))
      .limit(1);
    const account = accounts[0];
    if (!account || account.userId !== userId) {
      return jsonError("errors.account_not_found", lang, 404);
    }
    const currency = (body.currency ?? rule.currency) as string;
    if (currency !== account.currency) {
      return NextResponse.json(
        errorBody("errors.rule_currency_mismatch", { currency: account.currency }, lang),
        { status: 400 },
      );
    }
  }
  if (body.category_id) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, body.category_id))
      .limit(1);
    if (cats.length === 0) return jsonError("errors.category_not_found", lang, 404);
  }

  const merged: Record<string, unknown> = { ...(rule as Record<string, unknown>), ...changed };
  const scheduleTouched = Object.keys(changed).some((column) => SCHEDULE_COLUMNS.has(column));
  if (opts.deprecated && body.frequency) {
    const legacy = frequencyToSchedule(body.frequency);
    if (legacy) {
      merged.interval_unit = legacy.unit;
      merged.interval_value = legacy.value;
    }
  }
  const today = serverTodayText();

  const patch: Partial<RuleInsert> = { updatedAt: storageNow() };
  const camelOf: Record<string, string> = {
    account_id: "accountId",
    category_id: "categoryId",
    amount: "amount",
    currency: "currency",
    type: "type",
    note: "note",
    is_active: "isActive",
    interval_unit: "intervalUnit",
    interval_value: "intervalValue",
    billing_anchor_day: "billingAnchorDay",
    start_date: "startDate",
    end_date: "endDate",
    cancellation_date: "cancellationDate",
    auto_renew: "autoRenew",
    payment_limit: "paymentLimit",
    notify_days_before: "notifyDaysBefore",
  };
  for (const column of PATCHABLE_COLUMNS) {
    if (changed[column] !== undefined) {
      (patch as Record<string, unknown>)[camelOf[column] as string] = changed[column];
    }
  }
  if (scheduleTouched || opts.deprecated) {
    patch.frequency = toLegacyFrequency(
      merged.interval_unit as string,
      merged.interval_value as number,
    );
  }
  if (opts.deprecated && body.next_date) {
    patch.nextDate = body.next_date;
    if (!merged.start_date) patch.startDate = body.next_date;
  } else if (scheduleTouched) {
    if (!merged.start_date) patch.startDate = merged.next_date as string;
    const derived = initialNextDate(
      { ...merged, start_date: (merged.start_date ?? rule.next_date) as string } as Parameters<
        typeof initialNextDate
      >[0],
      today,
    );
    if (derived) patch.nextDate = derived;
  }
  if (Object.keys(patch).length <= 1) {
    return jsonError("errors.no_fields_to_update", lang, 400);
  }

  const events: {
    type: string;
    old: Record<string, unknown> | null;
    new: Record<string, unknown> | null;
  }[] = [];
  if (
    changed.amount !== undefined &&
    !new Decimal(changed.amount as number).equals(rule.amount as string)
  ) {
    events.push({
      type: "price_changed",
      old: { amount: rule.amount, currency: rule.currency },
      new: { amount: String(changed.amount), currency: merged.currency as string },
    });
  }
  if (changed.currency !== undefined && changed.currency !== rule.currency) {
    events.push({
      type: "currency_changed",
      old: { currency: rule.currency },
      new: { currency: changed.currency as string },
    });
  }
  if (scheduleTouched) {
    events.push({
      type: "schedule_changed",
      old: pick(rule as Record<string, unknown>, SCHEDULE_COLUMNS),
      new: pick(merged, SCHEDULE_COLUMNS),
    });
  }
  if (changed.is_active !== undefined && changed.is_active !== rule.is_active) {
    events.push({
      type: changed.is_active ? "resumed" : "paused",
      old: { is_active: rule.is_active },
      new: { is_active: changed.is_active as boolean },
    });
  }

  const updated = await updateReturning(
    schema.recurringRules,
    schema.recurringRules.id,
    id,
    patch,
    eq(schema.recurringRules.userId, userId),
  );
  if (!updated) return jsonError("errors.rule_not_found", lang, 404);

  for (const event of events) {
    await db.insert(schema.recurringHistory).values({
      ruleId: id,
      userId,
      eventType: event.type,
      oldValue: event.old,
      newValue: event.new,
      effectiveDate: updated.nextDate,
      createdAt: storageNow(),
    });
  }

  const response = NextResponse.json(toSnakeKeys(updated));
  if (opts.deprecated) response.headers.set("Deprecation", "true");
  return response;
}

/** PATCH /api/v1/recurring/:id — partial update (only sent columns bind). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return applyRuleUpdate(request, parseIdParam((await params).id));
}

/** PUT /api/v1/recurring/:id — kept for one release (the SPA still PUTs the whole row). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return applyRuleUpdate(request, parseIdParam((await params).id), { deprecated: true });
}

/** DELETE /api/v1/recurring/:id — owner only; the owner's shares go with it. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);

  const deleted = await deleteReturning(
    schema.recurringRules,
    schema.recurringRules.id,
    id,
    eq(schema.recurringRules.userId, userId),
  );
  if (!deleted) return jsonError("errors.rule_not_found", lang, 404);
  await db
    .delete(schema.entityShares)
    .where(
      and(
        eq(schema.entityShares.entityType, "recurring"),
        eq(schema.entityShares.entityId, id),
        eq(schema.entityShares.ownerId, userId),
      ),
    );
  return new NextResponse(null, { status: 204 });
}
