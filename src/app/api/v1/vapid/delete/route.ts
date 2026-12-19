import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { deliveryStore } from "@/lib/profile-delivery";
import { resolveUser } from "@/lib/session";

/** POST /api/v1/vapid/delete — removes the VAPID keys and every subscription. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  await deliveryStore.setVapid(resolved.user.userId, null);
  return NextResponse.json({ success: true });
}
