import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  getUserRow,
  jsonError,
  profilePayload,
  resolveUser,
} from "@/lib/auth-session";

/** The signed-in account's profile payload. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const user = await getUserRow(resolved.user.userId);
  if (!user) {
    return jsonError("auth.user_not_found", await getUserLang(resolved.user.userId), 404);
  }
  return NextResponse.json(profilePayload(user));
}
