import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { deleteReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { loadOccurrenceFlags, ownedRuleOrResponse } from "@/lib/server/recurring-rules";
import { occurrenceAllowed } from "@/lib/server/recurring-schedule";

interface SkipBody {
  rule_id?: number;
  date?: string;
  note?: string;
}

/** POST /api/v1/recurring/occurrences/skip — skips an occurrence (no ledger). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as SkipBody;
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

  const existing = await db
    .select({ id: schema.recurringExceptions.id })
    .from(schema.recurringExceptions)
    .where(
      and(
        eq(schema.recurringExceptions.ruleId, rule.id as number),
        eq(schema.recurringExceptions.occurrenceDate, date),
      ),
    )
    .limit(1);
  let skipped = false;
  if (existing.length === 0) {
    await db.insert(schema.recurringExceptions).values({
      ruleId: rule.id as number,
      occurrenceDate: date,
      kind: "skipped",
      note: body.note ?? null,
      createdAt: storageNow(),
    });
    skipped = true;
  }
  await db.insert(schema.recurringHistory).values({
    ruleId: rule.id as number,
    userId: resolved.user.userId,
    eventType: "skipped",
    oldValue: null,
    newValue: { date },
    effectiveDate: date,
    createdAt: storageNow(),
  });

  return NextResponse.json({ success: true, rule_id: rule.id, date, skipped }, { status: 201 });
}

/** DELETE /api/v1/recurring/occurrences/skip — un-skips an occurrence. */
export async function DELETE(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { rule_id?: number; date?: string };
  const lang = await getUserLang(resolved.user.userId);

  const owned = await ownedRuleOrResponse(resolved.user.userId, body.rule_id ?? 0, lang);
  if ("response" in owned) return owned.response;
  const { rule } = owned;

  const existingRows = await db
    .select({ id: schema.recurringExceptions.id })
    .from(schema.recurringExceptions)
    .where(
      and(
        eq(schema.recurringExceptions.ruleId, rule.id as number),
        eq(schema.recurringExceptions.occurrenceDate, body.date as string),
        eq(schema.recurringExceptions.kind, "skipped"),
      ),
    )
    .limit(1);
  const existingId = existingRows[0]?.id;
  const deleted = existingId
    ? await deleteReturning(schema.recurringExceptions, schema.recurringExceptions.id, existingId)
    : undefined;
  return NextResponse.json({ success: true, deleted: deleted !== undefined });
}
