import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow } from "@/lib/auth-session";
import { isUniqueViolation } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { assertUrlAllowed } from "@/lib/server/ssrf";

interface SubscribeBody {
  subscription?: {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };
}

function validEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 768) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** POST /api/v1/subscribe — upserts a browser push subscription for the caller. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const body = (await request.json().catch(() => ({}))) as SubscribeBody;
  const sub = body.subscription;
  if (
    !validEndpoint(sub?.endpoint) ||
    !sub.keys?.p256dh ||
    sub.keys.p256dh.length > 500 ||
    !sub.keys?.auth ||
    sub.keys.auth.length > 500
  ) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  // The endpoint is a capability the server will POST to: it must be an https URL
  // on a public address (the HomeHub pattern). Delivery re-checks at connect time.
  try {
    await assertUrlAllowed(sub.endpoint);
  } catch {
    return jsonError("errors.invalid_request", lang, 400);
  }
  // One row per endpoint, whoever owns it: the same browser signing into another
  // account reassigns the subscription instead of colliding with the unique index.
  const existing = await db
    .select({ id: schema.pushSubscriptions.id })
    .from(schema.pushSubscriptions)
    .where(eq(schema.pushSubscriptions.endpoint, sub.endpoint))
    .limit(1);
  if (existing[0]) {
    await db
      .update(schema.pushSubscriptions)
      .set({ userId: resolved.user.userId, p256Dh: sub.keys.p256dh, auth: sub.keys.auth })
      .where(eq(schema.pushSubscriptions.id, existing[0].id));
  } else {
    try {
      await db.insert(schema.pushSubscriptions).values({
        userId: resolved.user.userId,
        endpoint: sub.endpoint,
        p256Dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        createdAt: storageNow(),
      });
    } catch (err) {
      // A parallel subscribe of the same endpoint landed first: take the row over.
      if (!isUniqueViolation(err)) throw err;
      await db
        .update(schema.pushSubscriptions)
        .set({ userId: resolved.user.userId, p256Dh: sub.keys.p256dh, auth: sub.keys.auth })
        .where(eq(schema.pushSubscriptions.endpoint, sub.endpoint));
    }
  }
  return NextResponse.json({ success: true });
}
