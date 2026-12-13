import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { resolveUser } from "@/lib/auth-session";

/** POST /api/v1/unsubscribe {endpoint} */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { endpoint?: string };
  if (body.endpoint) {
    await db
      .delete(schema.pushSubscriptions)
      .where(
        and(
          eq(schema.pushSubscriptions.endpoint, body.endpoint),
          eq(schema.pushSubscriptions.userId, resolved.user.userId),
        ),
      );
  }
  return NextResponse.json({ success: true });
}
