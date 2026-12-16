import { asc, ne } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { resolveUser } from "@/lib/auth-session";

/** GET /api/v1/users/directory — id + login of everyone else (share picker). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayUsername: schema.users.displayUsername,
    })
    .from(schema.users)
    .where(ne(schema.users.id, resolved.user.userId))
    .orderBy(asc(schema.users.username));
  return NextResponse.json(rows.map((r) => ({ id: r.id, login: r.displayUsername ?? r.username })));
}
