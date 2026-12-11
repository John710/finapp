/**
 * FinApp — the global catalog guard (categories, tags). Every user may
 * create entries, but changing, deleting or merging one rewrites every
 * user's transactions, recurring rules and budgets, so those stay with the
 * administrator. Non-admins get a 403 in the uniform envelope.
 */
import type { NextResponse } from "next/server";
import { getUserLang, jsonError, type SessionUser } from "../auth-session.ts";

export async function catalogAdminResponse(user: SessionUser): Promise<NextResponse | null> {
  if (user.role === "admin") return null;
  return jsonError("errors.catalog_admin_only", await getUserLang(user.userId), 403);
}
