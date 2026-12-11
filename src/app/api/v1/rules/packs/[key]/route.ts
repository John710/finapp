import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { packRules } from "@/lib/server/rule-packs";

/** GET /api/v1/rules/packs/:key — the pack's rules in preview shape. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const rules = packRules((await params).key);
  if (!rules) return jsonError("errors.rule_pack_not_found", lang, 404);
  return NextResponse.json(rules);
}
