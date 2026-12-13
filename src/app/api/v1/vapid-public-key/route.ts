import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { resolveUser } from "@/lib/auth-session";

/** GET /api/v1/vapid-public-key — the caller's configured public key, if any. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({ publicKey: schema.users.vapidPublicKey })
    .from(schema.users)
    .where(eq(schema.users.id, resolved.user.userId))
    .limit(1);
  return NextResponse.json({ publicKey: rows[0]?.publicKey || null });
}
