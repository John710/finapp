import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser, toSnakeKeys } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

const LOG_LIMIT = 20;

/** GET /api/v1/import/log — what was imported, when, and how it went. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const rows = await db
    .select({
      id: schema.importLog.id,
      format: schema.importLog.format,
      filename: schema.importLog.filename,
      createdAt: schema.importLog.createdAt,
      rowsTotal: schema.importLog.rowsTotal,
      rowsCreated: schema.importLog.rowsCreated,
      rowsDuplicate: schema.importLog.rowsDuplicate,
      rowsSkipped: schema.importLog.rowsSkipped,
      rowsFailed: schema.importLog.rowsFailed,
      accountName: schema.accounts.name,
    })
    .from(schema.importLog)
    .leftJoin(schema.accounts, eq(schema.accounts.id, schema.importLog.accountId))
    .where(eq(schema.importLog.userId, resolved.user.userId))
    .orderBy(desc(schema.importLog.createdAt), desc(schema.importLog.id))
    .limit(LOG_LIMIT);
  return NextResponse.json(toSnakeKeys(rows));
}
