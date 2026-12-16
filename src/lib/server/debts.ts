/**
 * FinApp — debt booking helpers shared by the debt handlers: the creation
 * booking transaction, schedule replacement and the installment lock
 * equivalent. Sequential writes replace the old BEGIN…COMMIT blocks (the
 * app is a single instance; validations run before writes wherever the
 * old code rolled back).
 */
import Decimal from "decimal.js";
import { asc, eq } from "drizzle-orm";
import { insertReturning } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import {
  bookingType,
  type DebtRow,
  getDebtCategoryId,
  getDebtWithAccess,
  installmentView,
  signOf,
} from "./debt-payments.ts";
import type { ScheduleRow } from "./debt-schedule.ts";
import { scheduleMatchesDebt, scheduleTotal } from "./debt-schedule.ts";

/** Fields booked on the account when a debt is created (see debts route). */
export function debtBookingChanged(
  old: { amount: string; currency: string; type: string; accountId: number | null },
  next: {
    amount: number | string;
    currency: string;
    type: string;
    account_id: number | null | undefined;
  },
): boolean {
  return (
    !new Decimal(old.amount).eq(new Decimal(next.amount)) ||
    old.currency !== next.currency ||
    old.type !== next.type ||
    (old.accountId ?? null) !== (next.account_id ?? null)
  );
}

export interface BookingRow {
  id: number;
  accountId: number;
  userId: number;
  amount: string;
  type: string;
  isSplit: boolean;
  accountCurrency: string;
  hasAttachments: boolean;
}

/** The transaction booked when the debt was created (paired by created_at + note). */
export async function findDebtBooking(debtId: number): Promise<BookingRow | null> {
  const debts = await db.select().from(schema.debts).where(eq(schema.debts.id, debtId)).limit(1);
  const debt = debts[0];
  if (!debt?.accountId) return null;
  const rows = await db
    .select({
      tx: schema.transactions,
      accountCurrency: schema.accounts.currency,
    })
    .from(schema.transactions)
    .innerJoin(schema.accounts, eq(schema.accounts.id, schema.transactions.accountId))
    .where(eq(schema.transactions.accountId, debt.accountId))
    .orderBy(asc(schema.transactions.id));
  const match = rows.find(
    (r) =>
      String(r.tx.createdAt) === String(debt.createdAt) &&
      r.tx.note === `debt_created:${debt.name}`,
  );
  if (!match) return null;
  const attachments = await db
    .select({ id: schema.attachments.id })
    .from(schema.attachments)
    .where(eq(schema.attachments.transactionId, match.tx.id))
    .limit(1);
  return {
    id: match.tx.id,
    accountId: match.tx.accountId,
    userId: match.tx.userId,
    amount: match.tx.amount,
    type: match.tx.type,
    isSplit: match.tx.isSplit,
    accountCurrency: match.accountCurrency,
    hasAttachments: attachments.length > 0,
  };
}

/** The creation booking as PUT keeps it (see the old route comment). */
export function bookingEditedByHand(booking: BookingRow, debt: DebtRow): boolean {
  if (booking.isSplit || booking.hasAttachments) return true;
  if (booking.type !== bookingType(debt.type)) return true;
  return (
    booking.accountCurrency === (debt.currency || "USD") &&
    !new Decimal(booking.amount).eq(new Decimal(debt.amount))
  );
}

/** Books the creation transaction on the account and applies its balance effect. */
export async function bookDebtCreation(args: {
  debt: DebtRow;
  account: { id: number; ownerId: number };
  amount: Decimal;
  userId: number;
}): Promise<void> {
  const txType = bookingType(args.debt.type);
  const categoryId = await getDebtCategoryId(txType, args.userId);
  await insertReturning(
    schema.transactions,
    {
      userId: args.account.ownerId,
      accountId: args.account.id,
      categoryId,
      amount: args.amount.toFixed(),
      type: txType,
      date: String(args.debt.createdAt).slice(0, 10),
      note: `debt_created:${args.debt.name}`,
      createdBy: args.userId,
      createdAt: args.debt.createdAt,
      updatedAt: args.debt.createdAt,
    },
    schema.transactions.id,
  );
  const rows = await db
    .select({ balance: schema.accounts.balance })
    .from(schema.accounts)
    .where(eq(schema.accounts.id, args.account.id))
    .limit(1);
  const balance = new Decimal(rows[0]?.balance ?? 0).plus(args.amount.times(signOf(txType)));
  await db
    .update(schema.accounts)
    .set({ balance: balance.toFixed() })
    .where(eq(schema.accounts.id, args.account.id));
}

export async function installmentCounts(
  debtId: number,
): Promise<{ total: number; settled: number }> {
  const rows = await db
    .select()
    .from(schema.debtInstallments)
    .where(eq(schema.debtInstallments.debtId, debtId));
  return {
    total: rows.length,
    settled: rows.filter((r) => r.status !== "due").length,
  };
}

/** Replaces a debt's schedule with validated rows (stored under the owner). */
export async function replaceSchedule(
  debtId: number,
  ownerId: number,
  rows: ScheduleRow[],
): Promise<Record<string, unknown>[]> {
  await db.delete(schema.debtInstallments).where(eq(schema.debtInstallments.debtId, debtId));
  if (rows.length === 0) return [];
  const ids: number[] = [];
  for (const r of rows) {
    const created = await insertReturning(
      schema.debtInstallments,
      {
        debtId,
        userId: ownerId,
        position: r.position,
        dueDate: r.due_date,
        amount: r.amount,
      },
      schema.debtInstallments.id,
    );
    ids.push(created.id);
  }
  const reread = await db
    .select()
    .from(schema.debtInstallments)
    .where(eq(schema.debtInstallments.debtId, debtId))
    .orderBy(asc(schema.debtInstallments.position));
  return reread.filter((r) => ids.includes(r.id)).map(installmentView);
}

export function scheduleError(
  schedule: {
    ok: boolean;
    error?: string;
    params?: Record<string, string | number>;
    rows?: ScheduleRow[];
  },
  amount: number | string,
  currency: string,
): [number, string, Record<string, string | number>] | null {
  if (!schedule.ok) return [400, schedule.error as string, schedule.params ?? {}];
  const rows = schedule.rows ?? [];
  if (rows.length && !scheduleMatchesDebt(rows, amount)) {
    return [
      422,
      "installments_sum_mismatch",
      {
        sum: scheduleTotal(rows).toFixed(),
        amount: new Decimal(amount).toFixed(),
        currency,
      },
    ];
  }
  return null;
}

/**
 * The installment with its debt, access-checked: 'edit' may write, 'view'
 * may not, none/gone is a 404. Mirrors the old lockInstallment (sequential
 * port: no row locks, single instance).
 */
export async function lockInstallment(
  userId: number,
  installmentId: number,
): Promise<
  | { status: number; key: string }
  | { debt: DebtRow; installment: typeof schema.debtInstallments.$inferSelect }
> {
  const found = await db
    .select({ debtId: schema.debtInstallments.debtId })
    .from(schema.debtInstallments)
    .where(eq(schema.debtInstallments.id, installmentId))
    .limit(1);
  const debtId = found[0]?.debtId;
  if (!debtId) return { status: 404, key: "installment_not_found" };
  const access = await getDebtWithAccess(userId, debtId);
  if (!access || access.access === "none") return { status: 404, key: "installment_not_found" };
  if (access.access !== "edit") return { status: 403, key: "not_allowed" };
  const rows = await db
    .select()
    .from(schema.debtInstallments)
    .where(eq(schema.debtInstallments.id, installmentId))
    .limit(1);
  const installment = rows[0];
  if (!installment || installment.debtId !== debtId) {
    return { status: 404, key: "installment_not_found" };
  }
  return { debt: access.debt, installment };
}
