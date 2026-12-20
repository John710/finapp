"use client";

/**
 * FinApp web — the progress bar of a savings goal.
 */

import { useI18n } from "@/i18n/client";
import { type Account, goalProgress } from "@/lib/accounts";
import { formatMoney } from "@/lib/format";

export function GoalBar({ account }: { account: Account }) {
  const { t, locale } = useI18n();
  const progress = goalProgress(account);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="tabular-nums">
          {formatMoney(account.balance, account.currency, locale)}
        </span>
        <span className="text-base-content/60 tabular-nums">
          {t("accounts.of")} {formatMoney(account.target_amount, account.currency, locale)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-base-200">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.min(progress, 100)}%` }}
        />
      </div>
      <span className="text-base-content/60 text-xs tabular-nums">
        {progress}% {t("accounts.completed")}
      </span>
    </div>
  );
}
