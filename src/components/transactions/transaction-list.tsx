"use client";

/**
 * FinApp web — the rows of the transactions screen.
 *
 * One list that reads well at both widths: the day, the category (with its color), the account, the
 * note, the tags and the amount on one line, stacking on a narrow screen. A row that sits on
 * somebody else's account says whose it is, a split part is marked and indented under its parent,
 * and the footer carries the count, a sum of what is loaded and the paging.
 */

import { ChevronLeft, ChevronRight, Pencil, Trash2, Wand2 } from "lucide-react";
import { useMemo } from "react";
import { Tooltip } from "@/components/tooltip";
import { amountTone, formatSignedMoney, noteText } from "@/components/transactions/format";
import type { Account, Transaction } from "@/components/transactions/types";
import { useI18n } from "@/i18n/client";
import { formatDay, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

interface TransactionListProps {
  items: Transaction[];
  total: number;
  limit: number;
  offset: number;
  accounts: Account[];
  onEdit: (item: Transaction) => void;
  onDelete: (item: Transaction) => void;
  /** "Make a rule from this row": the description becomes the condition. */
  onMakeRule: (item: Transaction) => void;
  onPage: (page: number) => void;
}

/** What the row is about: a split, a transfer, or the category it was filed under. */
function CategoryChip({ item }: { item: Transaction }) {
  const t = useI18n().t;

  if (item.is_split) {
    return <span className="badge badge-secondary badge-sm">{t("transactions.split")}</span>;
  }
  // The paired leg of a transfer is an income row that points back at its source account.
  if (item.type === "transfer" || (item.type === "income" && item.transfer_to_account_id)) {
    return <span className="badge badge-sm">{t("transactions.types.transfer")}</span>;
  }
  if (!item.category_name) {
    return <span className="text-base-content/60 text-sm">{t("categories.uncategorized")}</span>;
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-sm">
      <span
        className={cn("size-2.5 rounded-full", !item.category_color && "bg-base-300")}
        style={{ backgroundColor: item.category_color ?? undefined }}
      />
      {item.category_name}
    </span>
  );
}

export function TransactionList({
  items,
  total,
  limit,
  offset,
  accounts,
  onEdit,
  onDelete,
  onMakeRule,
  onPage,
}: TransactionListProps) {
  const { t, locale } = useI18n();

  const accountById = new Map(accounts.map((account) => [account.id, account]));

  // The API counts rows; a sum can only be made of the rows this page loaded, so it says so
  // below. A transfer and its paired leg are skipped: they move money between accounts.
  const sums = useMemo(() => {
    const byCurrency = new Map<string, { income: number; expense: number }>();
    for (const item of items) {
      if (item.transfer_to_account_id) continue;
      if (item.type !== "income" && item.type !== "expense") continue;
      const currency = item.account_currency ?? "USD";
      const entry = byCurrency.get(currency) ?? { income: 0, expense: 0 };
      entry[item.type] += Number(item.amount ?? 0);
      byCurrency.set(currency, entry);
    }
    return [...byCurrency.entries()];
  }, [items]);

  const page = Math.floor(offset / limit) + 1;
  const pageCount = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="overflow-hidden rounded-box border border-base-300 bg-base-100">
      <ul className="divide-y divide-base-300">
        {items.map((item) => {
          const isLeg = item.type === "income" && Boolean(item.transfer_to_account_id);
          // A split part and a transfer's incoming leg are managed through their own row.
          const deletable = !item.parent_id && !isLeg;
          const editable = deletable && !item.is_split;
          // A rule reads the bank's own description, so a row without one has nothing to match.
          const ruleable = editable && Boolean(item.note?.trim());
          const note = noteText(item, accountById, t);

          return (
            <li
              key={item.id}
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3",
                item.parent_id && "bg-base-200/50 ps-8",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <CategoryChip item={item} />
                  <span className="min-w-0 truncate text-sm">{note || "—"}</span>
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-base-content/60 text-xs">
                  <span className="tabular-nums">{formatDay(item.date, locale)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{item.account_name}</span>
                  {item.parent_id && (
                    <span className="badge badge-xs">{t("transactions.split")}</span>
                  )}
                  {item.owner_login && (
                    <Tooltip label={t("transactions.owner")}>
                      <span className="badge badge-sm">{item.owner_login}</span>
                    </Tooltip>
                  )}
                  {item.tags?.map((tag) => (
                    <span
                      key={tag.id}
                      className={cn("badge badge-sm", tag.color && "border-transparent text-white")}
                      style={{ backgroundColor: tag.color ?? undefined }}
                    >
                      {tag.name}
                    </span>
                  ))}
                </span>
              </span>

              <span className={cn("shrink-0 text-sm tabular-nums", amountTone(item.type))}>
                {formatSignedMoney(item, locale)}
              </span>

              <span className="flex shrink-0 items-center gap-0.5">
                {ruleable && (
                  <Tooltip label={t("transactions.make_rule")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-square"
                      aria-label={t("transactions.make_rule")}
                      onClick={() => onMakeRule(item)}
                    >
                      <Wand2 className="size-4" />
                    </button>
                  </Tooltip>
                )}
                {editable && (
                  <Tooltip label={t("common.edit")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-square"
                      aria-label={t("common.edit")}
                      onClick={() => onEdit(item)}
                    >
                      <Pencil className="size-4" />
                    </button>
                  </Tooltip>
                )}
                {deletable && (
                  <Tooltip label={t("common.delete")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-square text-error"
                      aria-label={t("common.delete")}
                      onClick={() => onDelete(item)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </Tooltip>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2 border-base-300 border-t px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 text-base-content/60 text-sm">
            <span>
              {t("transactions.total")}:{" "}
              <span className="text-base-content tabular-nums">{total}</span>
            </span>
            {sums.map(([currency, sum]) => (
              <span key={currency} className="flex items-center gap-1.5">
                <span className="text-success tabular-nums">
                  +{formatMoney(sum.income, currency, locale)}
                </span>
                <span className="tabular-nums">−{formatMoney(sum.expense, currency, locale)}</span>
              </span>
            ))}
          </span>
          {items.length > 0 && (
            <span className="text-base-content/60 text-xs">
              {t("transactions.sum_hint", { count: items.length })}
            </span>
          )}
        </div>

        {pageCount > 1 && (
          <span className="flex items-center gap-1">
            <Tooltip label={t("common.prev")}>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square"
                aria-label={t("common.prev")}
                disabled={page <= 1}
                onClick={() => onPage(page - 1)}
              >
                <ChevronLeft className="size-4" />
              </button>
            </Tooltip>
            <span className="px-1 text-sm tabular-nums">
              {page} / {pageCount}
            </span>
            <Tooltip label={t("common.next")}>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square"
                aria-label={t("common.next")}
                disabled={page >= pageCount}
                onClick={() => onPage(page + 1)}
              >
                <ChevronRight className="size-4" />
              </button>
            </Tooltip>
          </span>
        )}
      </div>
    </div>
  );
}
