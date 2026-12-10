"use client";

/**
 * FinApp web — the shape of an account.
 *
 * `GET /accounts` returns the person's own accounts plus the ones shared with them, and adds
 * `owner_login` / `is_shared` / `access` on top of the row. Only the owner may change an account
 * (the API filters the update by `user_id`), so `access === "owner"` is what the buttons check.
 */

export const ACCOUNT_TYPES = ["card", "cash", "crypto", "other", "goal"] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  currency: string;
  balance: number | string;
  color: string | null;
  icon: string | null;
  target_amount: number | string | null;
  sort_order: number;
  is_archived: boolean;
  /** The login of the person who shared the account; null for one's own. */
  owner_login?: string | null;
  is_shared?: boolean;
  access?: string;
}

/** Whether this person may edit or delete the account. */
export function canManage(account: Account): boolean {
  return account.access === "owner" || account.access === undefined;
}

/** How much of a savings goal is filled, in percent. */
export function goalProgress(account: Account): number {
  const target = Number(account.target_amount ?? 0);
  if (!target) return 0;
  return Math.round((Number(account.balance) / target) * 100);
}
