import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { resolveUser } from "@/lib/auth-session";

/** POST /api/v1/notifications/read-all */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  await db
    .update(schema.notifications)
    .set({ isRead: true, activeDedupeKey: null })
    .where(
      and(
        eq(schema.notifications.userId, resolved.user.userId),
        eq(schema.notifications.isRead, false),
      ),
    );
  return NextResponse.json({ success: true });
}
