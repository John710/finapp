import { eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import { getUserLang, resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { visibleAccountIds } from "@/lib/server/visibility";
import { isUniqueViolation } from "@/lib/sql-errors";

/**
 * GET /api/v1/tags — every tag (global), with usage counts covering only the
 * transactions the caller can see: tags are shared, other ledgers are not.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  const tags = await db.select().from(schema.tags);
  const visible = await visibleAccountIds(userId);
  const counts = new Map<number, number>();
  if (visible.length > 0) {
    const links = await db
      .select({
        tagId: schema.transactionTags.tagId,
        transactionId: schema.transactionTags.transactionId,
      })
      .from(schema.transactionTags)
      .innerJoin(
        schema.transactions,
        eq(schema.transactions.id, schema.transactionTags.transactionId),
      )
      .where(inArray(schema.transactions.accountId, visible));
    for (const link of links) {
      counts.set(link.tagId, (counts.get(link.tagId) ?? 0) + 1);
    }
  }
  const rows = tags
    .map((t) => ({ ...t, transaction_count: counts.get(t.id) ?? 0 }))
    .sort((a, b) => b.transaction_count - a.transaction_count || a.name.localeCompare(b.name));
  return NextResponse.json(toSnakeKeys(rows));
}

/** POST /api/v1/tags — creates a global tag (any user may). */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    color?: string | null;
  };
  try {
    const created = await insertReturning(
      schema.tags,
      { name: body.name as string, color: body.color || null },
      schema.tags.id,
    );
    return NextResponse.json(toSnakeKeys(created), { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(
        errorBody("errors.duplicate", {}, await getUserLang(resolved.user.userId)),
        { status: 409 },
      );
    }
    throw err;
  }
}
