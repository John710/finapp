import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { serverTodayText } from "@/lib/server/recurring-rules";
import { createTransaction } from "@/lib/server/transaction-create";
import { getUserLang, jsonError, resolveUser } from "@/lib/session";

/** Books a regular income or expense from an integration using FinApp's transaction service. */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const { userId } = resolved.user;
  const body = await request.json().catch(() => null);
  if (!body || (body.type !== "income" && body.type !== "expense")) {
    return jsonError("errors.invalid_request", await getUserLang(userId), 400);
  }
  const response = await createTransaction(userId, {
    account_id: body.account_id,
    category_id: body.category_id,
    amount: body.amount,
    type: body.type,
    date: body.date || serverTodayText(),
    note: typeof body.note === "string" ? body.note : undefined,
  });
  if (!response.ok) return response;
  const { id, account_id, category_id, amount, type, date, note } = await response.json();
  return NextResponse.json(
    { transaction: { id, account_id, category_id, amount, type, date, note } },
    { status: 201 },
  );
}
