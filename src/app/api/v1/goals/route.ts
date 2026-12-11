import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, resolveUser, storageNow } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { goalView, loadContext, resolveTracking } from "@/lib/server/goals";

/** GET /api/v1/goals — own goals (archived excluded unless asked), with computed progress. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const includeArchived = ["1", "true"].includes(
    request.nextUrl.searchParams.get("includeArchived") ?? "",
  );
  const goals = await db
    .select()
    .from(schema.goals)
    .where(
      includeArchived
        ? eq(schema.goals.userId, userId)
        : and(eq(schema.goals.userId, userId), isNull(schema.goals.archivedAt)),
    )
    .orderBy(
      sql`case when ${schema.goals.archivedAt} is null then 0 else 1 end asc`,
      desc(schema.goals.createdAt),
    );
  if (goals.length === 0) return NextResponse.json([]);
  const ctx = await loadContext(userId, goals);
  return NextResponse.json(goals.map((g) => goalView(g, ctx)));
}

interface GoalBody {
  name?: string;
  target_amount?: number;
  initial_amount?: number;
  currency?: string;
  target_date?: string | null;
  tracking_type?: string;
  account_id?: number | null;
  debt_id?: number | null;
}

/** POST /api/v1/goals */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as GoalBody;
  const trackingType = body.tracking_type || "manual";
  const link = await resolveTracking(
    userId,
    trackingType,
    body.account_id || null,
    body.debt_id || null,
  );
  if ("error" in link && link.error) {
    return NextResponse.json(errorBody(link.error[1], {}, lang), { status: link.error[0] });
  }
  const account = "account" in link ? link.account : null;
  const debt = "debt" in link ? link.debt : null;
  const initialAmount = body.initial_amount ?? (account ? Number(account.balance || 0) : 0);
  const currency = body.currency || account?.currency || debt?.currency || "USD";
  const created = await insertReturning(
    schema.goals,
    {
      userId,
      name: body.name as string,
      targetAmount: String(body.target_amount),
      initialAmount: String(initialAmount),
      currency,
      targetDate: body.target_date || null,
      trackingType,
      accountId: account ? account.id : null,
      debtId: debt ? debt.id : null,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.goals.id,
  );
  const ctx = await loadContext(userId, [created]);
  return NextResponse.json(goalView(created, ctx), { status: 201 });
}
