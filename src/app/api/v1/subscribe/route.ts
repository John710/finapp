import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { ProfileError } from "@/lib/profile-contract";
import { subscribeUsingCurrentKey } from "@/lib/profile-delivery";
import { getUserLang, jsonError, resolveUser } from "@/lib/session";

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
    return url.protocol === "https:" && !url.username && !url.password && !url.hash;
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
  const sub = body?.subscription;
  const keys = sub?.keys;
  if (
    !validEndpoint(sub?.endpoint) ||
    typeof keys?.p256dh !== "string" ||
    !keys.p256dh ||
    keys.p256dh.length > 500 ||
    typeof keys.auth !== "string" ||
    !keys.auth ||
    keys.auth.length > 500
  ) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  try {
    await subscribeUsingCurrentKey(resolved.user.userId, {
      endpoint: sub.endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
    });
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error;
    return jsonError("errors.invalid_request", lang, error.status);
  }
  return NextResponse.json({ success: true });
}
