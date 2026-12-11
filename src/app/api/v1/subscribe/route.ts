import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

interface SubscribeBody {
  subscription?: {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
}

/** POST /api/v1/subscribe — upserts a browser push subscription for the caller. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as SubscribeBody;
  const sub = body.subscription;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const existing = await db
    .select({ id: schema.pushSubscriptions.id })
    .from(schema.pushSubscriptions)
    .where(
      and(
        eq(schema.pushSubscriptions.userId, resolved.user.userId),
        eq(schema.pushSubscriptions.endpoint, sub.endpoint),
      ),
    )
    .limit(1);
  if (existing[0]) {
    await db
      .update(schema.pushSubscriptions)
      .set({ p256Dh: sub.keys.p256dh, auth: sub.keys.auth })
      .where(eq(schema.pushSubscriptions.id, existing[0].id));
  } else {
    await db.insert(schema.pushSubscriptions).values({
      userId: resolved.user.userId,
      endpoint: sub.endpoint,
      p256Dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      createdAt: storageNow(),
    });
  }
  return NextResponse.json({ success: true });
}
