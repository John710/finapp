import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";

/**
 * POST /api/v1/admin/clear-database — wipes the caller's own ledger data
 * (accounts, transactions, debts, budgets, rules, notifications, pushes
 * and their share grants). Sequential deletes replace the old transaction;
 * the order follows the old FK-safe sequence.
 */
export async function POST(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;

  await db.delete(schema.debtPayments).where(eq(schema.debtPayments.userId, userId));
  await db.delete(schema.debts).where(eq(schema.debts.userId, userId));
  await db.delete(schema.budgets).where(eq(schema.budgets.userId, userId));
  await db.delete(schema.transactions).where(eq(schema.transactions.userId, userId));
  await db.delete(schema.recurringRules).where(eq(schema.recurringRules.userId, userId));
  await db.delete(schema.notifications).where(eq(schema.notifications.userId, userId));
  await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
  await db.delete(schema.accounts).where(eq(schema.accounts.userId, userId));
  // entity_shares has no FK to the shared entity: the caller's grants on the
  // accounts/budgets/debts/rules deleted above would linger as orphans.
  await db.delete(schema.entityShares).where(eq(schema.entityShares.ownerId, userId));

  return NextResponse.json({ success: true, message: "Database cleared successfully" });
}
