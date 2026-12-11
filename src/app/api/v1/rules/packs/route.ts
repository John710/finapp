import { isNotNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { listPacks } from "@/lib/server/rule-packs";

/** GET /api/v1/rules/packs — shipped starter packs, installed marked. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const rows = await db
    .select({ packKey: schema.rules.packKey })
    .from(schema.rules)
    .where(isNotNull(schema.rules.packKey));
  const installed = new Set(rows.map((r) => r.packKey));
  return NextResponse.json(
    listPacks(lang).map((pack) => ({ ...pack, installed: installed.has(pack.key) })),
  );
}
