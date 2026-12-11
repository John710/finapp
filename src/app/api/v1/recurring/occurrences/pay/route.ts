import Decimal from "decimal.js";
import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { loadOccurrenceFlags, ownedRuleOrResponse } from "@/lib/server/recurring-rules";
import { occurrenceAllowed } from "@/lib/server/recurring-schedule";

interface PayBody {
  rule_id?: number;
  date?: string;
  amount?: number;
  note?: string;
}

function signedAmount(amount: string | number, type: string): string {
  return new Decimal(amount).times(type === "income" ? 1 : -1).toString();
}

async function adjustBalance(accountId: number, ownerId: number, delta: string): Promise<void> {
  const rows = await db
    .select({ balance: schema.accounts.balance })
    .from(schema.accounts)
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)))
    .limit(1);
  const balance = new Decimal(rows[0]?.balance ?? 0).plus(delta);
  await db
    .update(schema.accounts)
    .set({ balance: balance.toFixed() })
    .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, ownerId)));
}

/** POST /api/v1/recurring/occurrences/pay — books one scheduled occurrence. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as PayBody;
  const lang = await getUserLang(resolved.user.userId);

  const owned = await ownedRuleOrResponse(resolved.user.userId, body.rule_id ?? 0, lang);
  if ("response" in owned) return owned.response;
  const { rule } = owned;
  const date = body.date as string;
  if (!occurrenceAllowed(rule, date)) {
    return jsonError("errors.occurrence_not_scheduled", lang, 400);
  }
  const { paid } = await loadOccurrenceFlags([rule.id as number]);
  if (paid.get(rule.id as number)?.has(date)) {
    return jsonError("errors.occurrence_already_paid", lang, 400);
  }

  const value = body.amount ?? rule.amount;
  const existing = await db
    .select({ id: schema.transactions.id })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.recurringRuleId, rule.id as number),
        eq(schema.transactions.date, date),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    return jsonError("errors.occurrence_already_paid", lang, 400);
  }

  const created = await insertReturning(
    schema.transactions,
    {
      userId: rule.user_id as number,
      accountId: rule.account_id as number,
      categoryId: (rule.category_id as number | null) ?? null,
      amount: String(value),
      type: rule.type as string,
      date,
      note: body.note ?? rule.note ?? null,
      recurringRuleId: rule.id as number,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.transactions.id,
  );
  await adjustBalance(
    rule.account_id as number,
    rule.user_id as number,
    signedAmount(value as number, rule.type as string),
  );
  await db
    .update(schema.recurringRules)
    .set({
      occurrencesPaid: (rule.occurrences_paid as number) + 1,
      lastRunDate: date,
      updatedAt: storageNow(),
    })
    .where(eq(schema.recurringRules.id, rule.id as number));
  await db.insert(schema.recurringHistory).values({
    ruleId: rule.id as number,
    userId: resolved.user.userId,
    eventType: "paid",
    oldValue: null,
    newValue: { date, amount: String(value) },
    effectiveDate: date,
    createdAt: storageNow(),
  });

  return NextResponse.json(
    { transaction_id: created.id, date, amount: String(value) },
    { status: 201 },
  );
}

/** DELETE /api/v1/recurring/occurrences/pay — undoes a schedule payment. */
export async function DELETE(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { rule_id?: number; date?: string };
  const lang = await getUserLang(resolved.user.userId);

  const owned = await ownedRuleOrResponse(resolved.user.userId, body.rule_id ?? 0, lang);
  if ("response" in owned) return owned.response;
  const { rule } = owned;
  const date = body.date as string;

  const rows = await db
    .select()
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.recurringRuleId, rule.id as number),
        eq(schema.transactions.date, date),
      ),
    )
    .limit(1);
  const tx = rows[0];
  if (!tx) {
    return NextResponse.json(errorBody("errors.occurrence_not_paid", {}, lang), { status: 400 });
  }
  await db.delete(schema.transactions).where(eq(schema.transactions.id, tx.id));
  await adjustBalance(
    tx.accountId,
    rule.user_id as number,
    new Decimal(signedAmount(tx.amount, tx.type)).negated().toString(),
  );
  if ((rule.occurrences_paid as number) > 0) {
    await db
      .update(schema.recurringRules)
      .set({
        occurrencesPaid: (rule.occurrences_paid as number) - 1,
        lastRunDate: null,
        updatedAt: storageNow(),
      })
      .where(eq(schema.recurringRules.id, rule.id as number));
  }
  return NextResponse.json({ success: true, transaction_id: tx.id, date });
}
