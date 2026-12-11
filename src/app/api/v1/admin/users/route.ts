import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createUserAccount } from "@/lib/auth-server";
import { getUserLang, isApiStatus, jsonError, resolveUser } from "@/lib/auth-session";
import { passwordTooLong } from "@/lib/credentials";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";

/** GET /api/v1/admin/users — admin only. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", await getUserLang(resolved.user.userId), 403);
  }
  const rows = await db
    .select({
      id: schema.users.id,
      login: schema.users.login,
      username: schema.users.username,
      displayUsername: schema.users.displayUsername,
      role: schema.users.role,
      createdAt: schema.users.createdAt,
      twoFactorEnabled: schema.users.twoFactorEnabled,
    })
    .from(schema.users)
    .orderBy(desc(schema.users.createdAt));
  return NextResponse.json(
    rows.map((r) => ({
      id: r.id,
      login: r.displayUsername ?? r.username ?? r.login,
      role: r.role,
      created_at: r.createdAt,
      totp_enabled: Boolean(r.twoFactorEnabled),
    })),
  );
}

interface CreateUserBody {
  login?: string;
  password?: string;
  role?: string;
}

/** POST /api/v1/admin/users — admin creates an account (registration stays closed). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (resolved.user.role !== "admin") {
    return jsonError("errors.admin_only", lang, 403);
  }
  const body = (await request.json().catch(() => ({}))) as CreateUserBody;
  if (!body.login || !body.password) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  if (passwordTooLong(body.password)) {
    return jsonError("auth.password_too_long", lang, 400);
  }
  try {
    const userId = await createUserAccount({
      login: body.login,
      password: body.password,
      role: body.role || "user",
    });
    const rows = await db
      .select({
        id: schema.users.id,
        login: schema.users.login,
        username: schema.users.username,
        displayUsername: schema.users.displayUsername,
        role: schema.users.role,
        createdAt: schema.users.createdAt,
      })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    const row = rows[0] as (typeof rows)[number];
    return NextResponse.json(
      {
        id: row.id,
        login: row.displayUsername ?? row.username ?? row.login,
        role: row.role,
        created_at: row.createdAt,
      },
      { status: 201 },
    );
  } catch (err) {
    if (isApiStatus(err, 409) || isApiStatus(err, 422)) {
      return NextResponse.json(errorBody("errors.login_taken", {}, lang), { status: 409 });
    }
    throw err;
  }
}
