import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { resolveUser, toWebHeaders } from "@/lib/auth-session";

/** The account's live sessions, with the current one marked. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const headers = toWebHeaders(request);
  const [list, current] = await Promise.all([
    auth.api.listSessions({ headers }),
    auth.api.getSession({ headers }),
  ]);
  const currentToken = current?.session?.token;
  return NextResponse.json({
    sessions: (list ?? []).map((s) => ({
      id: s.token,
      created_at: s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt),
      expires_at: s.expiresAt instanceof Date ? s.expiresAt.toISOString() : String(s.expiresAt),
      is_current: currentToken ? currentToken === s.token : false,
    })),
  });
}
