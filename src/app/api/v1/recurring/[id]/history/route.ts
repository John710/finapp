import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { rateLimited } from "@/lib/rate-limit";
import { loadRule } from "@/lib/server/recurring-rules";

/** GET /api/v1/recurring/:id/history?limit= — the rule's event history. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  if (rateLimited(`recurring-history:${userId}`, 30)) {
    return jsonError("errors.too_many_requests", await getUserLang(userId), 429);
  }
  const lang = await getUserLang(userId);
  const id = parseIdParam((await params).id);
  if (id === null) return jsonError("errors.invalid_request", lang, 400);
  const rule = await loadRule(userId, id);
  if (!rule) return jsonError("errors.rule_not_found", lang, 404);

  const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "200");
  const limit = Math.min(Math.max(limitParam || 200, 1), 500);

  const rows = await db
    .select({
      id: schema.recurringHistory.id,
      eventType: schema.recurringHistory.eventType,
      oldValue: schema.recurringHistory.oldValue,
      newValue: schema.recurringHistory.newValue,
      effectiveDate: schema.recurringHistory.effectiveDate,
      createdAt: schema.recurringHistory.createdAt,
      actorId: schema.recurringHistory.userId,
      actorDisplayUsername: schema.users.displayUsername,
      actorUsername: schema.users.username,
    })
    .from(schema.recurringHistory)
    .leftJoin(schema.users, eq(schema.users.id, schema.recurringHistory.userId))
    .where(eq(schema.recurringHistory.ruleId, rule.id as number))
    .orderBy(desc(schema.recurringHistory.createdAt), desc(schema.recurringHistory.id))
    .limit(limit);

  return NextResponse.json(
    rows.map((r) => ({
      ...(toSnakeKeys(r) as Record<string, unknown>),
      actor_login: r.actorUsername ?? r.actorDisplayUsername,
    })),
  );
}
