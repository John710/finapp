"use client";

/**
 * FinApp web — one account.
 *
 * The identifier travels in the query string (`/accounts/view?id=3`), because the export has no
 * dynamic route segments. The account itself comes from `GET /accounts` (the API has no single-account
 * endpoint) and its movements from `GET /transactions?account_id=...`, paged fifty at a time.
 */

import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AccountFormModal } from "@/components/account-form-modal";
import { AccountIcon } from "@/components/account-icon";
import { CardPanel } from "@/components/cards/card-panel";
import { GoalBar } from "@/components/goal-bar";
import { useAuth } from "@/components/providers/auth-provider";
import { SkeletonCards, SkeletonHeader, SkeletonRows } from "@/components/skeleton";
import { type Locale, useI18n } from "@/i18n/client";
import { type Account, canManage } from "@/lib/accounts";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

interface Movement {
  id: number;
  date: string;
  amount: number | string;
  type: string;
  note?: string | null;
  category_name?: string | null;
  category_color?: string | null;
  account_currency?: string | null;
  transfer_to_account_id?: number | null;
}

interface MovementPage {
  items: Movement[];
  total: number;
}

/** A transfer leg (the income row a transfer wrote on the other account) is shown as a transfer. */
function isTransfer(movement: Movement): boolean {
  return movement.type === "transfer" || Boolean(movement.transfer_to_account_id);
}

function signedAmount(movement: Movement, account: Account | null, locale: Locale): string {
  const currency = movement.account_currency ?? account?.currency ?? "USD";
  const value = formatMoney(movement.amount, currency, locale);
  if (isTransfer(movement)) return value;
  if (movement.type === "income") return `+${value}`;
  if (movement.type === "expense") return `−${value}`;
  return value;
}

function AccountView() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const params = useSearchParams();
  const id = Number(params.get("id"));

  const [account, setAccount] = useState<Account | null>(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [rows, setRows] = useState<Movement[]>([]);
  const [total, setTotal] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const base = user?.base_currency ?? "USD";
  const valid = Number.isFinite(id) && id > 0;

  useEffect(() => {
    if (!valid) {
      setAccountLoading(false);
      return;
    }
    let active = true;
    setAccountLoading(true);
    void (async () => {
      try {
        const list = await api<Account[]>("/accounts");
        if (active) setAccount(list.find((item) => item.id === id) ?? null);
      } catch (err) {
        if (active) setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setAccountLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, valid, t]);

  useEffect(() => {
    if (!valid) {
      setListLoading(false);
      return;
    }
    let active = true;
    setListLoading(true);
    setRows([]);
    setTotal(0);
    void (async () => {
      try {
        const data = await api<MovementPage>(
          `/transactions?account_id=${id}&limit=${PAGE_SIZE}&offset=0`,
        );
        if (active) {
          setRows(data.items);
          setTotal(data.total);
        }
      } catch (err) {
        if (active) setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setListLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, valid, t]);

  const loadMore = useCallback(async () => {
    if (loadingMore || rows.length >= total) return;
    setLoadingMore(true);
    try {
      const data = await api<MovementPage>(
        `/transactions?account_id=${id}&limit=${PAGE_SIZE}&offset=${rows.length}`,
      );
      setRows((previous) => [...previous, ...data.items]);
      setTotal(data.total);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoadingMore(false);
    }
  }, [id, loadingMore, rows.length, total, t]);

  if (error) {
    return <p className="text-error text-sm">{error}</p>;
  }

  if (accountLoading) {
    return (
      <div className="flex flex-col gap-6">
        <SkeletonHeader action />
        <SkeletonCards count={3} />
        <SkeletonRows rows={6} />
      </div>
    );
  }

  if (!account) {
    return (
      <div className="flex flex-col gap-4">
        <Link href="/accounts" className="btn btn-ghost btn-sm w-fit">
          <ArrowLeft className="size-4" />
          {t("nav.accounts")}
        </Link>
        <p className="text-base-content/60 text-sm">{t("accounts.empty")}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          href="/accounts"
          className="btn btn-circle btn-ghost btn-sm"
          aria-label={t("common.back")}
        >
          <ArrowLeft className="size-4" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold font-serif text-2xl">
          {account.name}
        </h1>
      </div>

      <section
        className={cn(
          "flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-5",
          account.is_archived && "opacity-60",
        )}
      >
        <div className="flex items-center gap-4">
          <span
            className="flex size-12 shrink-0 items-center justify-center rounded-field text-white"
            style={{ backgroundColor: account.color ?? "#64748b" }}
          >
            <AccountIcon type={account.type} icon={account.icon} className="size-6" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-base-content/60 text-sm">
              {t(`accounts.types.${account.type}`)} · {account.currency}
              {account.owner_login && ` · @${account.owner_login}`}
            </span>
            <span className="font-semibold text-2xl tabular-nums">
              {formatMoney(account.balance, account.currency, locale)}
            </span>
            {account.is_archived && (
              <span className="badge badge-ghost badge-sm w-fit">{t("accounts.archived")}</span>
            )}
          </div>
          {canManage(account) && (
            <button
              type="button"
              className="btn btn-ghost btn-sm shrink-0"
              onClick={() => setEditing(true)}
            >
              <Pencil className="size-4" />
              {t("common.edit")}
            </button>
          )}
        </div>
        {account.type === "goal" && <GoalBar account={account} />}
      </section>

      {account.type === "card" && <CardPanel account={account} />}

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("transactions.title")}</h2>

        {listLoading ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("transactions.empty")}</p>
        ) : (
          <div className="overflow-hidden rounded-box border border-base-300 bg-base-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-base-content/60 text-xs uppercase tracking-wide">
                  <th className="px-4 py-2.5 font-medium">{t("transactions.date")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("categories.title")}</th>
                  <th className="px-4 py-2.5 font-medium">{t("common.name")}</th>
                  <th className="px-4 py-2.5 text-right font-medium">{t("transactions.amount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-base-300">
                {rows.map((movement) => (
                  <tr key={movement.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-base-content/60">
                      {formatDate(movement.date, locale)}
                    </td>
                    <td className="px-4 py-2.5">
                      {isTransfer(movement) ? (
                        <span className="badge badge-info badge-sm">
                          {t("transactions.types.transfer")}
                        </span>
                      ) : movement.category_name ? (
                        <span
                          className="badge badge-sm border-0"
                          style={{
                            backgroundColor: `${movement.category_color ?? "#64748b"}20`,
                            color: movement.category_color ?? undefined,
                          }}
                        >
                          {movement.category_name}
                        </span>
                      ) : (
                        <span className="text-base-content/50">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{movement.note ?? "—"}</td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-right tabular-nums",
                        movement.type === "income" && !isTransfer(movement) && "text-success",
                      )}
                    >
                      {signedAmount(movement, account, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length < total && (
              <div className="flex items-center justify-between border-base-300 border-t px-4 py-2.5 text-base-content/60 text-sm">
                <span className="tabular-nums">
                  {rows.length} / {total}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                >
                  {loadingMore ? t("common.loading") : t("common.load_more")}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <AccountFormModal
        open={editing}
        account={account}
        baseCurrency={base}
        onClose={() => setEditing(false)}
        onSaved={(saved) =>
          setAccount((previous) => (previous ? { ...previous, ...saved } : saved))
        }
      />
    </div>
  );
}

export default function AccountViewPage() {
  // useSearchParams needs a boundary; the page itself is a static file.
  return (
    <Suspense fallback={null}>
      <AccountView />
    </Suspense>
  );
}
