import crypto from "node:crypto";
import { desc } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/** How long a fresh invite stays usable unless the administrator says otherwise. */
const DEFAULT_TTL_DAYS = 7;
const DAY_MS = 86_400_000;

/** GET /api/v1/invites — admin only: every invite ever handed out. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.not_allowed", lang, 403);
  }
  const rows = await db
    .select({
      id: schema.invites.id,
      code: schema.invites.code,
      role: schema.invites.role,
      createdAt: schema.invites.createdAt,
      expiresAt: schema.invites.expiresAt,
      usedAt: schema.invites.usedAt,
      usedBy: schema.invites.usedBy,
    })
    .from(schema.invites)
    .orderBy(desc(schema.invites.createdAt), desc(schema.invites.id));
  return NextResponse.json(toSnakeKeys(rows));
}

interface CreateInviteBody {
  role?: string;
  expires_in_days?: number;
}

/** POST /api/v1/invites — admin only: mint a one-person invite link. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.not_allowed", lang, 403);
  }
  const body = (await request.json().catch(() => ({}))) as CreateInviteBody;
  const role = body.role === "admin" ? "admin" : "user";
  const rawDays = body.expires_in_days;
  const days = Number.isInteger(rawDays)
    ? Math.min(Math.max(rawDays as number, 0), 3650)
    : DEFAULT_TTL_DAYS;
  const expiresAt = days > 0 ? storageNow(days * DAY_MS) : null;
  const code = crypto.randomBytes(16).toString("base64url");

  const created = await insertReturning(
    schema.invites,
    { code, role, createdBy: resolved.user.userId, expiresAt },
    schema.invites.id,
  );
  return NextResponse.json(
    {
      id: created.id,
      code: created.code,
      role: created.role,
      created_at: created.createdAt,
      expires_at: created.expiresAt,
    },
    { status: 201 },
  );
}
