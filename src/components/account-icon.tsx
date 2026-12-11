"use client";

/**
 * FinApp web — the icon of an account.
 *
 * The API keeps the icon as a plain string (the name of a preset). An account without one falls back
 * to the icon of its type, so a card that never had an icon still reads as a card.
 */

import { Banknote, Bitcoin, Coins, CreditCard, Landmark, PiggyBank, Wallet } from "lucide-react";
import type { IconMap } from "@/components/icon-picker";
import type { AccountType } from "@/lib/accounts";

export const ACCOUNT_ICONS: IconMap = {
  wallet: Wallet,
  card: CreditCard,
  cash: Banknote,
  coins: Coins,
  crypto: Bitcoin,
  bank: Landmark,
  savings: PiggyBank,
};

/** The order the picker shows the presets in. */
export const ACCOUNT_ICON_NAMES = ["wallet", "card", "cash", "coins", "crypto", "bank", "savings"];

const TYPE_ICONS: IconMap = {
  card: CreditCard,
  cash: Banknote,
  crypto: Bitcoin,
  goal: PiggyBank,
  other: Wallet,
};

export function AccountIcon({
  type,
  icon,
  className,
}: {
  type: AccountType;
  icon?: string | null;
  className?: string;
}) {
  const Icon = (icon ? ACCOUNT_ICONS[icon] : undefined) ?? TYPE_ICONS[type] ?? Wallet;
  return <Icon className={className} />;
}
