import { asc, count, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { MAX_RULES, validateRule } from "@/lib/server/rule-validation";

/** GET /api/v1/rules — the caller's own rules in run order. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select()
    .from(schema.rules)
    .where(eq(schema.rules.userId, resolved.user.userId))
    .orderBy(asc(schema.rules.priority), asc(schema.rules.id));
  return NextResponse.json(toSnakeKeys(rows));
}

/** POST /api/v1/rules */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const validated = validateRule(body, lang);
  if ("error" in validated) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const rule = validated.rule;

  const counts = await db
    .select({ value: count() })
    .from(schema.rules)
    .where(eq(schema.rules.userId, userId));
  if (Number(counts[0]?.value ?? 0) >= MAX_RULES) {
    return NextResponse.json(errorBody("errors.rule_limit", { max: MAX_RULES }, lang), {
      status: 400,
    });
  }

  const created = await insertReturning(
    schema.rules,
    {
      userId,
      name: rule.name as string,
      conditionsOp: rule.conditions_op ?? "and",
      conditions: rule.conditions ?? [],
      actions: rule.actions ?? [],
      priority: rule.priority ?? 100,
      isActive: rule.is_active ?? true,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.rules.id,
  );
  return NextResponse.json(toSnakeKeys(created), { status: 201 });
}
