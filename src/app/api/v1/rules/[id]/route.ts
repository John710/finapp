import { eq } from "drizzle-orm";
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
import { validateRule } from "@/lib/server/rule-validation";

/** PATCH /api/v1/rules/:id — partial update (only sent fields bind). */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const validated = validateRule(body, lang, { partial: true, requireName: false });
  if ("error" in validated) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const rule = validated.rule;

  const patch: Partial<typeof schema.rules.$inferInsert> = { updatedAt: storageNow() };
  if (rule.name !== undefined) patch.name = rule.name;
  if (rule.conditions_op !== undefined) patch.conditionsOp = rule.conditions_op;
  if (rule.conditions !== undefined) patch.conditions = rule.conditions;
  if (rule.actions !== undefined) patch.actions = rule.actions;
  if (rule.priority !== undefined) patch.priority = rule.priority;
  if (rule.is_active !== undefined) patch.isActive = rule.is_active;

  if (Object.keys(patch).length <= 1) {
    return jsonError("errors.no_fields_to_update", lang, 400);
  }

  const updated = await updateReturning(
    schema.rules,
    schema.rules.id,
    id,
    patch,
    eq(schema.rules.userId, userId),
  );
  if (!updated) return jsonError("errors.rule_not_found", lang, 404);
  return NextResponse.json(toSnakeKeys(updated));
}

/** DELETE /api/v1/rules/:id */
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
    schema.rules,
    schema.rules.id,
    id,
    eq(schema.rules.userId, userId),
  );
  if (!deleted) return jsonError("errors.rule_not_found", lang, 404);
  return NextResponse.json({ success: true });
}
