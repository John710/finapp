import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "@/db/helpers";
import { db } from "@/db/index";
import { schema } from "@/db/schema";
import {
  getUserLang,
  jsonError,
  parseIdParam,
  resolveUser,
  storageNow,
  toSnakeKeys,
} from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { findStatementOverlap, parseCardStatementBody } from "@/lib/server/card-statements";
import { accountForRead, accountForWrite } from "@/lib/server/visibility";
import { isUniqueViolation } from "@/lib/sql-errors";

type Params = { params: Promise<{ id: string }> };

/** GET /api/v1/accounts/:id/card-statements — statements, newest period first. */
export async function GET(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);
  if (!(await accountForRead(resolved.user.userId, accountId))) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  const rows = await db
    .select()
    .from(schema.cardStatements)
    .where(eq(schema.cardStatements.accountId, accountId))
    .orderBy(desc(schema.cardStatements.periodEnd), desc(schema.cardStatements.id));
  return NextResponse.json(toSnakeKeys(rows));
}

/** POST /api/v1/accounts/:id/card-statements — one bank statement snapshot. */
export async function POST(request: NextRequest, { params }: Params) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  const accountId = parseIdParam((await params).id);
  if (accountId === null) return jsonError("errors.invalid_request", lang, 400);
  const account = await accountForWrite(resolved.user.userId, accountId);
  if (!account) return jsonError("errors.account_not_found", lang, 404);

  const parsed = parseCardStatementBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return jsonError("errors.invalid_request", lang, 400);

  const existing = await db
    .select({
      id: schema.cardStatements.id,
      periodStart: schema.cardStatements.periodStart,
      periodEnd: schema.cardStatements.periodEnd,
    })
    .from(schema.cardStatements)
    .where(eq(schema.cardStatements.accountId, accountId));
  if (findStatementOverlap(existing, parsed.data)) {
    return NextResponse.json(errorBody("errors.card_statement_overlap", {}, lang), { status: 409 });
  }

  try {
    const created = await insertReturning(
      schema.cardStatements,
      { ...parsed.data, accountId, userId: account.ownerId, updatedAt: storageNow() },
      schema.cardStatements.id,
    );
    return NextResponse.json(toSnakeKeys(created), { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json(errorBody("errors.card_statement_overlap", {}, lang), {
        status: 409,
      });
    }
    throw err;
  }
}
