import { createApiKeyToken } from "@/lib/api-key-token";
import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";

/** GET /api/v1/users/tokens — metadata only (plaintext is shown once at creation). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({
      id: schema.apiTokens.id,
      name: schema.apiTokens.name,
      last4: schema.apiTokens.last4,
      createdAt: schema.apiTokens.createdAt,
      lastUsedAt: schema.apiTokens.lastUsedAt,
    })
    .from(schema.apiTokens)
    .where(eq(schema.apiTokens.userId, resolved.user.userId))
    .orderBy(desc(schema.apiTokens.createdAt));
  return NextResponse.json(toSnakeKeys(rows));
}

/** POST /api/v1/users/tokens {name} — the plaintext is returned exactly once. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as { name?: string };
  if (!body.name) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const { token, tokenHash, last4 } = createApiKeyToken({ encoding: "hex" });
  const created = await insertReturning(
    schema.apiTokens,
    {
      userId: resolved.user.userId,
      name: body.name,
      tokenHash,
      last4,
      createdAt: storageNow(),
    },
    schema.apiTokens.id,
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
