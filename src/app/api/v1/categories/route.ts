import { asc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, jsonError, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { sanitizeSvg } from "@/lib/sanitize-svg";
import { isUniqueViolation } from "@/lib/sql-errors";

/** GET /api/v1/categories — global, shared by every user of the instance. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select()
    .from(schema.categories)
    .orderBy(asc(schema.categories.type), asc(schema.categories.name));
  return NextResponse.json(toSnakeKeys(rows));
}

interface CategoryBody {
  name?: string;
  type?: string;
  color?: string | null;
  icon?: string | null;
  icon_custom?: string | null;
  parent_id?: number | null;
}

/** POST /api/v1/categories — creates a global category (any user may). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const body = (await request.json().catch(() => ({}))) as CategoryBody;

  if (body.parent_id) {
    const parents = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, body.parent_id))
      .limit(1);
    if (parents.length === 0) {
      return jsonError("errors.parent_category_not_found", lang, 404);
    }
  }
  try {
    const created = await insertReturning(
      schema.categories,
      {
        name: body.name as string,
        type: body.type as string,
        color: body.color ?? null,
        icon: body.icon ?? null,
        iconCustom: sanitizeSvg(body.icon_custom),
        parentId: body.parent_id ?? null,
      },
      schema.categories.id,
    );
    return NextResponse.json(toSnakeKeys(created), { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.duplicate", {}, lang), { status: 409 });
    }
    throw err;
  }
}
