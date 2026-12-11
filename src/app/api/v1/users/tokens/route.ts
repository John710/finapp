import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** GET /api/v1/users/tokens — metadata only (plaintext is shown once at creation). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({
      id: schema.apiTokens.id,
      name: schema.apiTokens.name,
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
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const created = await insertReturning(
    schema.apiTokens,
    {
      userId: resolved.user.userId,
      name: body.name,
      tokenHash,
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
