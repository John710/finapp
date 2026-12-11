import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import {
  isNotificationType,
  type NotificationPrefs,
  parseNotificationPrefs,
  resolveNotificationPrefs,
} from "@/lib/server/notify-types";

/**
 * GET/PATCH /api/v1/users/notification-prefs — the caller's per-type
 * notification switches (as in HomeHub's profile/notifications). GET
 * resolves absent switches to on; PATCH merges single toggles, keeping only
 * known source types.
 */

/** GET — the resolved preferences (every known type, defaulting to on). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const [row] = await db
    .select({ prefs: schema.users.notificationPrefs })
    .from(schema.users)
    .where(eq(schema.users.id, resolved.user.userId))
    .limit(1);
  return NextResponse.json({ prefs: resolveNotificationPrefs(parseNotificationPrefs(row?.prefs)) });
}

interface PatchBody {
  prefs?: Record<string, unknown>;
}

/** PATCH {prefs: {type: bool}} — merges the sent switches into the stored ones. */
export async function PATCH(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const body = (await request.json().catch(() => ({}))) as PatchBody;
  const incoming = body.prefs;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    return jsonError("errors.invalid_request", lang, 400);
  }

  const [row] = await db
    .select({ prefs: schema.users.notificationPrefs })
    .from(schema.users)
    .where(eq(schema.users.id, resolved.user.userId))
    .limit(1);
  const merged: NotificationPrefs = { ...parseNotificationPrefs(row?.prefs) };
  for (const [type, enabled] of Object.entries(incoming)) {
    if (isNotificationType(type) && typeof enabled === "boolean") {
      merged[type] = enabled;
    }
  }
  await db
    .update(schema.users)
    .set({ notificationPrefs: JSON.stringify(merged) })
    .where(eq(schema.users.id, resolved.user.userId));
  return NextResponse.json({
    prefs: resolveNotificationPrefs(merged),
  });
}
