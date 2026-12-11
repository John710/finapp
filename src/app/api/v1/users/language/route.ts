import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** Stores the account's UI language (the header switcher posting here). */
export async function PATCH(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { language?: string };
  if (body.language) {
    await db
      .update(schema.users)
      .set({ language: body.language })
      .where(eq(schema.users.id, resolved.user.userId));
  }
  return NextResponse.json({ success: true });
}
