"use client";

/**
 * FinApp web — the transactions screen.
 *
 * The ledger: a filter bar over `GET /transactions`, the rows it answers with, paging over
 * `total`, and one window that creates, edits and deletes a transaction. The filters live in the
 * address bar, so a filtered view can be reloaded or shared; the sum in the footer is made of the
 * rows that are loaded, because the API counts rows and does not total them.
 */

import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { RuleFormModal } from "@/components/rules/rule-form-modal";
import type { RuleDraft } from "@/components/rules/types";
import { SkeletonRows } from "@/components/skeleton";
import { FilterBar } from "@/components/transactions/filter-bar";
import { TransactionForm } from "@/components/transactions/transaction-form";
import { TransactionList } from "@/components/transactions/transaction-list";
import type {
  Transaction,
  TransactionFilters,
  TransactionPage,
} from "@/components/transactions/types";
import { useT } from "@/i18n/client";
import { api } from "@/lib/api";
import { useLookups } from "@/lib/use-lookups";
import { cn } from "@/lib/utils";

/** How many rows a page holds; the API accepts up to 200. */
const LIMIT = 50;

const NO_FILTERS: TransactionFilters = {
  search: "",
  account_id: "",
  category_id: "",
  type: "",
  from: "",
  to: "",
  tag_id: "",
};

const FILTER_KEYS = Object.keys(NO_FILTERS) as Array<keyof TransactionFilters>;

/** The filters a link carried in; anything unknown is dropped rather than sent to the API. */
function filtersFromUrl(params: { get: (key: string) => string | null }): TransactionFilters {
  const read = (key: keyof TransactionFilters) => params.get(key) ?? "";
  const type = read("type");
  return {
    search: read("search"),
    account_id: read("account_id"),
    category_id: read("category_id"),
    type: type === "income" || type === "expense" || type === "transfer" ? type : "",
    from: read("from"),
    to: read("to"),
    tag_id: read("tag_id"),
  };
}

function queryString(filters: TransactionFilters, page: number): string {
  const query = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    if (filters[key]) query.set(key, filters[key]);
  }
  query.set("limit", String(LIMIT));
  query.set("offset", String((page - 1) * LIMIT));
  return query.toString();
}

function TransactionsScreen() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const params = useSearchParams();
  const { accounts, categories, tags } = useLookups();

  const [filters, setFilters] = useState<TransactionFilters>(() => filtersFromUrl(params));
  const [page, setPage] = useState(() => {
    const value = Number(params.get("page"));
    return Number.isFinite(value) && value > 1 ? Math.floor(value) : 1;
  });
  const [data, setData] = useState<TransactionPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [ruleDraft, setRuleDraft] = useState<RuleDraft | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);

  // The search, mobile actions and bookmarks can open the form directly.
  const linked = params.get("new") === "1";
  const entry = params.get("entry");
  const initialType = entry === "income" || entry === "transfer" ? entry : "expense";

  function closeForm() {
    setFormOpen(false);
    if (!linked) return;
    const query = new URLSearchParams(params.toString());
    query.delete("new");
    query.delete("entry");
    router.replace(query.size ? `/transactions?${query}` : "/transactions", { scroll: false });
  }

  // The handlers below keep their identity across renders, so they read the filters from here.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const syncUrl = useCallback(
    (next: TransactionFilters, nextPage: number) => {
      const query = new URLSearchParams();
      for (const key of FILTER_KEYS) {
        if (next[key]) query.set(key, next[key]);
      }
      if (nextPage > 1) query.set("page", String(nextPage));
      const search = query.toString();
      router.replace(search ? `/transactions?${search}` : "/transactions", { scroll: false });
    },
    [router],
  );

  const applyFilters = useCallback(
    (patch: Partial<TransactionFilters>) => {
      const next = { ...filtersRef.current, ...patch };
      setFilters(next);
      setPage(1);
      syncUrl(next, 1);
    },
    [syncUrl],
  );

  const resetFilters = useCallback(() => applyFilters(NO_FILTERS), [applyFilters]);

  const goToPage = useCallback(
    (next: number) => {
      setPage(next);
      syncUrl(filtersRef.current, next);
      window.scrollTo(0, 0);
    },
    [syncUrl],
  );

  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision is the trigger that reloads after an edit
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const answer = await api<TransactionPage>(`/transactions?${queryString(filters, page)}`, {
          signal: controller.signal,
        });
        if (!active) return;
        setData(answer);
        setError(null);
      } catch (err) {
        // A cancelled request is the next view already loading, not a failure to report.
        if (!active || (err as Error)?.name === "AbortError") return;
        setError((err as { message?: string })?.message ?? null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [filters, page, revision]);

  const remove = useCallback(
    async (item: Transaction) => {
      const agreed = await confirm({ description: t("common.confirm_delete"), danger: true });
      if (!agreed) return;
      try {
        await api(`/transactions/${item.id}`, { method: "DELETE" });
        toast.success(t("common.deleted"));
        refresh();
      } catch (err) {
        toast.error((err as { message?: string })?.message ?? t("common.error"));
      }
    },
    [confirm, t, toast, refresh],
  );

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (item: Transaction) => {
    setEditing(item);
    setFormOpen(true);
  };

  // "Make a rule from this row": the bank's own description becomes the condition and the
  // category the row already has becomes the action, so the window opens ready to save.
  const openRule = (item: Transaction) => {
    const note = (item.note ?? "").trim();
    const fallback = categories.find((category) => category.type === item.type) ?? categories[0];
    const categoryId = item.category_id ?? fallback?.id;
    setRuleDraft({
      name: note.slice(0, 100),
      conditions_op: "and",
      conditions: [{ field: "note", op: "contains", value: note }],
      actions: categoryId ? [{ op: "set_category", value: categoryId }] : [],
    });
    setRuleOpen(true);
  };

  // A quiet line while the first page is on its way, the empty text when nothing matches, and the
  // rows otherwise; the filter bar above stays put through all three.
  let list = <SkeletonRows rows={8} />;
  if (data && data.items.length === 0) {
    list = <p className="text-base-content/60 text-sm">{t("transactions.empty")}</p>;
  } else if (data) {
    list = (
      <div className={cn("transition-opacity", loading && "opacity-60")}>
        <TransactionList
          items={data.items}
          total={data.total}
          limit={data.limit || LIMIT}
          offset={data.offset}
          accounts={accounts}
          onEdit={openEdit}
          onDelete={(item) => void remove(item)}
          onMakeRule={openRule}
          onPage={goToPage}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("transactions.title")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("transactions.add")}
        </button>
      </div>

      <FilterBar
        filters={filters}
        accounts={accounts}
        categories={categories}
        tags={tags}
        onChange={applyFilters}
        onReset={resetFilters}
      />

      {error && <p className="text-error text-sm">{error}</p>}

      {list}

      {(formOpen || linked) && (
        <TransactionForm
          key={linked ? initialType : (editing?.id ?? "new")}
          editing={linked ? null : editing}
          initialType={linked ? initialType : undefined}
          accounts={accounts}
          categories={categories}
          tags={tags}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            refresh();
          }}
        />
      )}

      {ruleOpen && (
        <RuleFormModal
          open
          rule={null}
          prefill={ruleDraft}
          accounts={accounts}
          categories={categories}
          tags={tags}
          onClose={() => setRuleOpen(false)}
          onSaved={() => setRuleOpen(false)}
        />
      )}
    </div>
  );
}

export default function TransactionsPage() {
  // The filters are read from the address bar, which needs a boundary in a static export.
  return (
    <Suspense fallback={null}>
      <TransactionsScreen />
    </Suspense>
  );
}
