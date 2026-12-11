import Decimal from "decimal.js";
import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, storageNow } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import {
  loadOccurrenceFlags,
  ownedRuleOrResponse,
  serverTodayText,
} from "@/lib/server/recurring-rules";
import { dueOccurrence, nextOccurrenceAfter } from "@/lib/server/recurring-schedule";

/** POST /api/v1/recurring/:id/run-now — generates the occurrence the schedule sits on. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);

  const owned = await ownedRuleOrResponse(userId, id, lang);
  if ("response" in owned) return owned.response;
  const { rule } = owned;

  const today = serverTodayText();
  const { paid, skipped } = await loadOccurrenceFlags([rule.id as number]);
  const cursor = dueOccurrence(
    rule,
    today,
    paid.get(rule.id as number) ?? new Set(),
    skipped.get(rule.id as number) ?? new Set(),
  );
  if (!cursor) {
    return jsonError("errors.schedule_never_occurs", lang, 400);
  }

  const existing = await db
    .select({ id: schema.transactions.id })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.recurringRuleId, rule.id as number),
        eq(schema.transactions.date, cursor),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    return NextResponse.json({
      occurrence: cursor,
      transaction_id: existing[0]?.id ?? null,
      created: false,
    });
  }

  const createdTx = await insertReturning(
    schema.transactions,
    {
      userId: rule.user_id as number,
      accountId: rule.account_id as number,
      categoryId: (rule.category_id as number | null) ?? null,
      amount: String(rule.amount),
      type: rule.type as string,
      date: cursor,
      note: rule.note ?? null,
      recurringRuleId: rule.id as number,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.transactions.id,
  );

  const balanceRows = await db
    .select({ balance: schema.accounts.balance })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, rule.account_id as number))
    .limit(1);
  const signed = new Decimal(rule.amount as string)
    .times(rule.type === "income" ? 1 : -1)
    .toString();
  await db
    .update(schema.accounts)
    .set({
      balance: new Decimal(balanceRows[0]?.balance ?? 0).plus(signed).toFixed(),
    })
    .where(eq(schema.accounts.id, rule.account_id as number));

  await db
    .update(schema.recurringRules)
    .set({
      occurrencesPaid: (rule.occurrences_paid as number) + 1,
      lastRunDate: cursor,
      nextDate: nextOccurrenceAfter(rule, cursor) ?? (rule.next_date as string),
      updatedAt: storageNow(),
    })
    .where(eq(schema.recurringRules.id, rule.id as number));

  await db.insert(schema.recurringHistory).values({
    ruleId: rule.id as number,
    userId,
    eventType: "paid",
    oldValue: null,
    newValue: { date: cursor, amount: rule.amount, run_now: true },
    effectiveDate: cursor,
    createdAt: storageNow(),
  });

  return NextResponse.json({ occurrence: cursor, transaction_id: createdTx.id, created: true });
}
