import { and, count, desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** GET /api/v1/notifications?limit=&offset=&type= — in-app notifications + unread count. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const q = request.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number.parseInt(q.get("limit") ?? "20", 10) || 20, 1), 100);
  const offset = Math.max(Number.parseInt(q.get("offset") ?? "0", 10) || 0, 0);
  const type = q.get("type");

  const rows = await db
    .select()
    .from(schema.notifications)
    .where(
      type
        ? and(eq(schema.notifications.userId, userId), eq(schema.notifications.type, type))
        : eq(schema.notifications.userId, userId),
    )
    .orderBy(desc(schema.notifications.createdAt))
    .limit(limit)
    .offset(offset);

  const counts = await db
    .select({ value: count() })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, userId), eq(schema.notifications.isRead, false)));

  return NextResponse.json({
    notifications: toSnakeKeys(rows),
    unread_count: Number(counts[0]?.value ?? 0),
  });
}
