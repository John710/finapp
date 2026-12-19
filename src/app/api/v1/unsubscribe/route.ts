import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { deliveryStore } from "@/lib/profile-delivery";
import { resolveUser } from "@/lib/session";

/** POST /api/v1/unsubscribe {endpoint} */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { endpoint?: string };
  if (typeof body?.endpoint === "string" && body.endpoint) {
    await deliveryStore.unsubscribe(resolved.user.userId, body.endpoint);
  }
  return NextResponse.json({ success: true });
}
