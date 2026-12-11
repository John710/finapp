import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser, storageNow, toSnakeKeys } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { visibleAccountIds } from "@/lib/server/visibility";

interface IntegrationTxBody {
  account_id?: number;
  category_id?: number | null;
  amount?: number;
  type?: string;
  date?: string;
  note?: string;
}

/**
 * POST /api/v1/integrations/transactions — the one write another app may
 * make: an ordinary income/expense transaction on a visible account.
 * Faithful to the previous implementation: no rules, no balance booking
 * (the row is the record; balances in FinApp are anchored on account rows
 * that the main transaction routes maintain).
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as IntegrationTxBody;
  const { account_id, category_id = null, amount, type, note } = body;

  const visible = await visibleAccountIds(userId);
  if (!account_id || !visible.includes(account_id)) {
    return jsonError("errors.account_not_found", lang, 404);
  }
  if (category_id !== null) {
    const cats = await db
      .select({ id: schema.categories.id })
      .from(schema.categories)
      .where(eq(schema.categories.id, category_id))
      .limit(1);
    if (cats.length === 0) return jsonError("errors.category_not_found", lang, 404);
  }

  const created = await insertReturning(
    schema.transactions,
    {
      userId,
      accountId: account_id,
      categoryId: category_id,
      amount: String(amount),
      type: type as string,
      date: body.date || serverTodayText(),
      note: note ?? null,
      createdAt: storageNow(),
      updatedAt: storageNow(),
    },
    schema.transactions.id,
  );

  const snake = toSnakeKeys(created) as Record<string, unknown>;
  return NextResponse.json(
    {
      transaction: {
        id: snake.id,
        account_id: snake.account_id,
        category_id: snake.category_id,
        amount: snake.amount,
        type: snake.type,
        date: snake.date,
        note: snake.note,
      },
    },
    { status: 201 },
  );
}
