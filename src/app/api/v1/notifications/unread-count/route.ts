import { and, count, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** GET /api/v1/notifications/unread-count */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const counts = await db
    .select({ value: count() })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.userId, resolved.user.userId),
        eq(schema.notifications.isRead, false),
      ),
    );
  return NextResponse.json({ count: Number(counts[0]?.value ?? 0) });
}
