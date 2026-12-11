import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser, storageNow } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** POST /api/v1/accounts/reorder {orders:[{id, sort_order}]} — own accounts only. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as {
    orders?: { id: number; sort_order: number }[];
  };
  const orders = Array.isArray(body.orders) ? body.orders : [];
  for (const item of orders) {
    await db
      .update(schema.accounts)
      .set({ sortOrder: item.sort_order, updatedAt: storageNow() })
      .where(
        and(eq(schema.accounts.id, item.id), eq(schema.accounts.userId, resolved.user.userId)),
      );
  }
  return NextResponse.json({ success: true });
}
