"use client";

/**
 * FinApp web — the filter bar of the transactions screen.
 *
 * Everything the list endpoint accepts is here: the search text, the account, the category, the
 * type, the tag and the date range. The selects and the dates apply at once; the search box waits
 * a moment after the last keystroke, so typing a word does not fire a request per letter.
 */

import { useEffect, useState } from "react";
import type { Account, Category, Tag, TransactionFilters } from "@/components/transactions/types";
import { useT } from "@/i18n/client";

interface FilterBarProps {
  filters: TransactionFilters;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  /** Merges a change into the filters; the screen goes back to page one and updates the address. */
  onChange: (patch: Partial<TransactionFilters>) => void;
  onReset: () => void;
}

const TYPES = [
  { value: "income", key: "categories.types.income" },
  { value: "expense", key: "categories.types.expense" },
  { value: "transfer", key: "transactions.types.transfer" },
];

export function FilterBar({
  filters,
  accounts,
  categories,
  tags,
  onChange,
  onReset,
}: FilterBarProps) {
  const t = useT();
  const [search, setSearch] = useState(filters.search);

  // A reset (or a filter restored from the address bar) has to reach the box as well.
  useEffect(() => {
    setSearch(filters.search);
  }, [filters.search]);

  useEffect(() => {
    if (search === filters.search) return;
    const timer = window.setTimeout(() => onChange({ search }), 300);
    return () => window.clearTimeout(timer);
  }, [search, filters.search, onChange]);

  return (
    <section className="grid items-end gap-3 rounded-box border border-base-300 bg-base-100 p-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="flex flex-col gap-1 text-xs sm:col-span-2">
        <span className="text-base-content/60">{t("common.search")}</span>
        <input
          className="input w-full"
          type="search"
          value={search}
          placeholder={t("transactions.note")}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("accounts.title")}</span>
        <select
          className="select w-full"
          value={filters.account_id}
          onChange={(event) => onChange({ account_id: event.target.value })}
        >
          <option value="">{t("common.all")}</option>
          {accounts.map((account) => (
            <option key={account.id} value={String(account.id)}>
              {account.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("categories.title")}</span>
        <select
          className="select w-full"
          value={filters.category_id}
          onChange={(event) => onChange({ category_id: event.target.value })}
        >
          <option value="">{t("common.all")}</option>
          {categories.map((category) => (
            <option key={category.id} value={String(category.id)}>
              {category.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("common.type")}</span>
        <select
          className="select w-full"
          value={filters.type}
          onChange={(event) => onChange({ type: event.target.value })}
        >
          <option value="">{t("common.all")}</option>
          {TYPES.map((item) => (
            <option key={item.value} value={item.value}>
              {t(item.key)}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("tags.title")}</span>
        <select
          className="select w-full"
          value={filters.tag_id}
          onChange={(event) => onChange({ tag_id: event.target.value })}
        >
          <option value="">{t("common.all")}</option>
          {tags.map((tag) => (
            <option key={tag.id} value={String(tag.id)}>
              {tag.name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("reports.from")}</span>
        <input
          className="input w-full"
          type="date"
          value={filters.from}
          onChange={(event) => onChange({ from: event.target.value })}
        />
      </label>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-base-content/60">{t("reports.to")}</span>
        <input
          className="input w-full"
          type="date"
          value={filters.to}
          onChange={(event) => onChange({ to: event.target.value })}
        />
      </label>

      <button type="button" className="btn btn-ghost justify-self-start" onClick={onReset}>
        {t("common.reset_filters")}
      </button>
    </section>
  );
}
