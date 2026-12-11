import { and, eq, ne } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { resolveUser, toWebHeaders } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** Ends every session except the current one. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const current = await auth.api.getSession({ headers: toWebHeaders(request) });
  if (current?.session?.token) {
    await db
      .delete(schema.session)
      .where(
        and(eq(schema.session.userId, userId), ne(schema.session.token, current.session.token)),
      );
  } else {
    await db.delete(schema.session).where(eq(schema.session.userId, userId));
  }
  return NextResponse.json({ success: true });
}
