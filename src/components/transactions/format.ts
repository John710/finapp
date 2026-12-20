/**
 * FinApp web — how a transaction row presents itself.
 *
 * Only what is specific to a transaction lives here; the formatting itself comes from lib/format,
 * so every screen writes money and days the same way.
 */

import type { Account, Transaction } from "@/components/transactions/types";
import type { Locale, Translator } from "@/i18n/client";
import { formatMoney } from "@/lib/format";

/** How an amount is signed: money in with a plus, money out with a minus, a transfer with neither. */
const SIGN: Record<string, string> = { income: "+", expense: "−" };

/** The amount with its direction, in the currency of the account it moved through. */
export function formatSignedMoney(item: Transaction, locale: Locale): string {
  const currency = item.account_currency ?? "USD";
  const amount = formatMoney(item.amount, currency, locale, item.account_type === "crypto");
  return `${SIGN[item.type] ?? ""}${amount}`;
}

/** Income reads green, a transfer muted, an expense in the ordinary text color. */
export function amountTone(type: string): string {
  if (type === "income") return "text-success";
  if (type === "transfer") return "text-base-content/60";
  return "text-base-content";
}

/**
 * What a row says about itself: a transfer is described by its counter account (the row has no
 * category), and the markers older versions wrote into the note are translated.
 */
export function noteText(item: Transaction, accounts: Map<number, Account>, t: Translator): string {
  const nameOf = (id: number | null) => (id ? accounts.get(id)?.name : undefined);

  if (item.type === "transfer" && item.transfer_to_account_id) {
    const target = nameOf(item.transfer_to_account_id) ?? item.note ?? "";
    return `${t("transactions.types.transfer")} → ${target}`;
  }
  // The paired leg of a transfer is an income row whose transfer_to_account_id holds the source.
  if (item.type === "income" && item.transfer_to_account_id) {
    const source = nameOf(item.transfer_to_account_id) ?? item.note ?? "";
    return `${t("transactions.types.transfer")} ← ${source}`;
  }
  if (!item.note) return "";
  return item.note
    .replace(/^Debt created:\s*/, `${t("debts.tx_created")}: `)
    .replace(/^debt_created:\s*/, `${t("debts.tx_created")}: `)
    .replace(/^Debt payment:\s*/, `${t("debts.tx_payment")}: `)
    .replace(/^debt_payment:\s*/, `${t("debts.tx_payment")}: `);
}
