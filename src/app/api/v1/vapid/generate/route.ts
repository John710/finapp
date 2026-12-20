import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { generateVAPIDKeys } from "web-push";
import { deliveryStore } from "@/lib/profile-delivery";
import { getUserLang, jsonError, resolveUser } from "@/lib/session";

/** POST /api/v1/vapid/generate {subject} — fresh VAPID keys; old subscriptions go. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { subject?: string };
  if (
    typeof body?.subject !== "string" ||
    body.subject.length > 248 ||
    !/^[^@\s]+@[^@\s]+$/.test(body.subject)
  ) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const keys = generateVAPIDKeys();
  const subject = "mailto:" + body.subject;
  await deliveryStore.setVapid(resolved.user.userId, { ...keys, subject });
  return NextResponse.json({ publicKey: keys.publicKey, subject });
}
