import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  getUserLang,
  jsonError,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { deleteReturning, insertReturning, updateReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { parseCardTermsBody } from "@/lib/server/card-statements";
import { accountForRead, accountForWrite } from "@/lib/server/visibility";

type Params = { params: Promise<{ id: string }> };

async function findTerms(accountId: number) {
  const rows = await db
    .select()
    .from(schema.cardTerms)
    .where(eq(schema.cardTerms.accountId, accountId))
    .limit(1);
  return rows[0];
}

/** GET /api/v1/accounts/:id/card-terms — the card terms, or null when unset. */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const accountId = parseIdParam((await params).id);
  if (accountId === null) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  if (!(await accountForRead(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", await getUserLang(resolved.user.userId), 404);
  }
  const terms = await findTerms(accountId);
  return NextResponse.json(terms ? toSnakeKeys(terms) : null);
}

/** PUT /api/v1/accounts/:id/card-terms — upsert the whole terms row. */
export async function PUT(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);
  const account = await accountForWrite(resolved.user.userId, accountId);
  if (!account) return jsonError("errors.account_not_found", lang, 404);

  const parsed = parseCardTermsBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return jsonError("errors.invalid_request", lang, 400);

  const existing = await findTerms(accountId);
  const updatedAt = storageNow();
  const saved = existing
    ? await updateReturning(
        schema.cardTerms,
        schema.cardTerms.id,
        existing.id,
        { ...parsed.data, updatedAt },
        eq(schema.cardTerms.accountId, accountId),
      )
    : await insertReturning(
        schema.cardTerms,
        { ...parsed.data, accountId, userId: account.ownerId, updatedAt },
        schema.cardTerms.id,
      );
  if (!saved) return jsonError("errors.account_not_found", lang, 404);
  return NextResponse.json(toSnakeKeys(saved));
}

/** DELETE /api/v1/accounts/:id/card-terms — removes the terms row. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);
  if (!(await accountForWrite(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const existing = await findTerms(accountId);
  if (!existing) return jsonError("errors.card_terms_not_found", lang, 404);
  await deleteReturning(
    schema.cardTerms,
    schema.cardTerms.id,
    existing.id,
    eq(schema.cardTerms.accountId, accountId),
  );
  return new NextResponse(null, { status: 204 });
}
