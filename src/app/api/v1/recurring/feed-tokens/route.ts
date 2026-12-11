import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { getReqLang } from "@/lib/i18n-server";

/** GET /api/v1/recurring/feed-tokens — the caller's feed tokens (metadata). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({
      id: schema.recurringFeedTokens.id,
      name: schema.recurringFeedTokens.name,
      createdAt: schema.recurringFeedTokens.createdAt,
      lastUsedAt: schema.recurringFeedTokens.lastUsedAt,
      revokedAt: schema.recurringFeedTokens.revokedAt,
    })
    .from(schema.recurringFeedTokens)
    .where(eq(schema.recurringFeedTokens.userId, resolved.user.userId))
    .orderBy(desc(schema.recurringFeedTokens.createdAt));
  return NextResponse.json(toSnakeKeys(rows));
}

/** POST /api/v1/recurring/feed-tokens — creates a token, shown once. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { name?: string };
  if (!body.name) {
    return jsonError("errors.invalid_request", getReqLang(request.headers), 400);
  }
  // A feed URL is typed and pasted, so it stays a UUID rather than 64 hex chars.
  const token = crypto.randomUUID();
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const created = await insertReturning(
    schema.recurringFeedTokens,
    {
      userId: resolved.user.userId,
      name: body.name,
      tokenHash,
      createdAt: storageNow(),
    },
    schema.recurringFeedTokens.id,
  );
  return NextResponse.json(
    {
      id: created.id,
      name: created.name,
      created_at: created.createdAt,
      token,
    },
    { status: 201 },
  );
}
