import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { getUserLang, jsonError, resolveUser, toWebHeaders } from "@/lib/auth-session";

/** Ends one session by its token (the current session cannot end itself). */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const { id } = await params;
  const headers = toWebHeaders(request);
  const lang = await getUserLang(resolved.user.userId);
  const [list, current] = await Promise.all([
    auth.api.listSessions({ headers }),
    auth.api.getSession({ headers }),
  ]);
  const target = (list ?? []).find((s) => s.token === id);
  if (!target) {
    return jsonError("auth.session_not_found", lang, 404);
  }
  if (current?.session?.token === target.token) {
    return jsonError("auth.cannot_terminate_current", lang, 400);
  }
  await auth.api.revokeSession({ body: { token: target.token }, headers });
  return NextResponse.json({ success: true });
}
