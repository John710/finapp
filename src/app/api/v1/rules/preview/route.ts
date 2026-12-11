import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { applyRules } from "@/lib/server/rule-engine";
import { knownTargets } from "@/lib/server/rule-service";
import { asInt, validateRule } from "@/lib/server/rule-validation";

/**
 * POST /api/v1/rules/preview — "what would this rule do to this row?"
 * Nothing is written.
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as {
    rule?: Record<string, unknown>;
    transaction?: Record<string, unknown>;
  };

  const validated = validateRule(body.rule, lang, { partial: false, requireName: false });
  if ("error" in validated) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const rule = validated.rule;
  const transaction = body.transaction;
  if (!transaction || typeof transaction !== "object") {
    return jsonError("errors.bad_request", lang, 400);
  }

  const known = await knownTargets();
  const { patch, matchedRuleIds } = applyRules(
    [
      {
        id: 0,
        priority: rule.priority ?? 100,
        conditions_op: rule.conditions_op ?? "and",
        conditions: rule.conditions ?? [],
        actions: rule.actions ?? [],
      },
    ],
    {
      type: (transaction.type as string) ?? "expense",
      amount: Number(transaction.amount) || 0,
      date: (transaction.date as string) ?? "",
      note: transaction.note ?? "",
      account_id: asInt(transaction.account_id),
      category_id: asInt(transaction.category_id),
      tags: [],
    },
    { known },
  );

  return NextResponse.json({
    matches: matchedRuleIds.length > 0,
    result: {
      category_id: patch.category_id ?? null,
      note: patch.note ?? String(transaction.note ?? ""),
      tags: patch.tags ?? [],
    },
  });
}

void errorBody;
