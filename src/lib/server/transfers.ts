/**
 * FinApp — transfer legs: the paired income leg of a transfer and the
 * credited amount in the target account's currency. Ported from the former
 * transaction routes; the semantics (pair id first, latest matching income
 * leg as the legacy fallback) are unchanged.
 */
import Decimal from "decimal.js";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { convertAmountDecimal, loadRates } from "./currency.ts";
import { accountForWrite } from "./visibility.ts";

export type TransactionRow = typeof schema.transactions.$inferSelect;

/** The paired income leg of a transfer, or the latest legacy match. */
export async function findTransferLeg(
  transfer: Pick<TransactionRow, "transferPairId" | "transferToAccountId" | "accountId" | "userId">,
): Promise<Pick<TransactionRow, "id" | "amount" | "type" | "userId"> | null> {
  if (transfer.transferPairId) {
    const rows = await db
      .select({
        id: schema.transactions.id,
        amount: schema.transactions.amount,
        type: schema.transactions.type,
        userId: schema.transactions.userId,
      })
      .from(schema.transactions)
      .where(eq(schema.transactions.id, transfer.transferPairId))
      .limit(1);
    if (rows[0]) return rows[0];
  }
  if (!transfer.transferToAccountId) return null;
  const rows = await db
    .select({
      id: schema.transactions.id,
      amount: schema.transactions.amount,
      type: schema.transactions.type,
      userId: schema.transactions.userId,
    })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.type, "income"),
        eq(schema.transactions.accountId, transfer.transferToAccountId),
        eq(schema.transactions.transferToAccountId, transfer.accountId),
        eq(schema.transactions.userId, transfer.userId),
        isNull(schema.transactions.transferPairId),
      ),
    )
    .orderBy(desc(schema.transactions.createdAt), desc(schema.transactions.id))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Amount credited to the target account of a transfer, in its currency.
 * Returns {amount: null, sourceCurrency, targetCurrency} when no exchange
 * rate links the two currencies.
 */
export async function creditedTransferAmount(
  amount: string | number | Decimal,
  sourceAccountId: number,
  targetAccountId: number,
): Promise<
  | { amount: string }
  | { amount: null; sourceCurrency: string | undefined; targetCurrency: string | undefined }
> {
  const [srcRows, tgtRows] = await Promise.all([
    db
      .select({ currency: schema.accounts.currency })
      .from(schema.accounts)
      .where(eq(schema.accounts.id, sourceAccountId))
      .limit(1),
    db
      .select({ currency: schema.accounts.currency })
      .from(schema.accounts)
      .where(eq(schema.accounts.id, targetAccountId))
      .limit(1),
  ]);
  const sourceCurrency = srcRows[0]?.currency;
  const targetCurrency = tgtRows[0]?.currency;
  if (!sourceCurrency || !targetCurrency || sourceCurrency === targetCurrency) {
    return { amount: new Decimal(amount).toString() };
  }
  const rates = await loadRates();
  const converted = convertAmountDecimal(amount, sourceCurrency, targetCurrency, rates);
  if (converted === null) {
    return { amount: null, sourceCurrency, targetCurrency };
  }
  return { amount: converted.toString() };
}

/**
 * A transfer's paired leg sits on (and credits) the counter account. Editing
 * or deleting the transfer rewrites that leg and that account's balance, so
 * the actor needs write access to the counter account too.
 */
export async function resolveTransferLeg(
  userId: number,
  tx: TransactionRow,
): Promise<{ leg: Awaited<ReturnType<typeof findTransferLeg>> } | { forbidden: true }> {
  if (tx.type !== "transfer" || !tx.transferToAccountId) return { leg: null };
  const leg = await findTransferLeg(tx);
  if (leg && !(await accountForWrite(userId, tx.transferToAccountId))) {
    return { forbidden: true };
  }
  return { leg };
}

/** Balance effect of a transaction on its own account, as a numeric string. */
export function signedAmount(amount: string | number | Decimal, type: string): string {
  return new Decimal(amount).times(type === "income" ? 1 : -1).toString();
}
