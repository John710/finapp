"use client";

/**
 * FinApp web — the accounts.
 *
 * One request (`GET /accounts`) brings the whole list: the person's own accounts plus the ones shared
 * with them. They are grouped the way the household reads them — regular accounts, crypto and savings
 * goals — and the create/edit window is the component the account page uses too.
 */

import { Archive, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AccountFormModal } from "@/components/account-form-modal";
import { AccountIcon } from "@/components/account-icon";
import { GoalBar } from "@/components/goal-bar";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ShareModal } from "@/components/share-modal";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { type Account, canManage } from "@/lib/accounts";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { cn } from "@/lib/utils";
import { formatMoney, formatNumber } from "@/lib/format";
import { useI18n } from "@/i18n/client";

const GROUPS: Array<{ key: string; title: string; types: string[] }> = [
  { key: "regular", title: "accounts.regular_title", types: ["card", "cash", "other"] },
  { key: "crypto", title: "accounts.crypto_title", types: ["crypto"] },
  { key: "goal", title: "accounts.goals_title", types: ["goal"] },
];

function AccountCard({
  account,
  onEdit,
  onDelete,
  onShare,
}: {
  account: Account;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
  onShare: (account: Account) => void;
}) {
  const { t, locale } = useI18n();
  const manage = canManage(account);
  const href = `/accounts/view?id=${account.id}`;

  return (
    <article
      className={cn(
        "flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4",
        account.is_archived && "opacity-60",
      )}
    >
      <Link href={href} className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-field text-white"
            style={{ backgroundColor: account.color ?? "#64748b" }}
          >
            <AccountIcon type={account.type} icon={account.icon} className="size-5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-center gap-1.5 font-medium">
              <span className="truncate">{account.name}</span>
              {account.is_shared && (
                <Tooltip label={t("sharing.shared_badge")}>
                  <Share2 className="size-3.5 shrink-0 text-primary" />
                </Tooltip>
              )}
              {account.is_archived && (
                <Archive className="size-3.5 shrink-0 text-base-content/50" />
              )}
            </span>
            <span className="truncate text-base-content/60 text-xs">
              {t(`accounts.types.${account.type}`)} · {account.currency}
              {account.owner_login && ` · @${account.owner_login}`}
            </span>
          </span>
        </div>

        {account.type === "crypto" ? (
          <span className="font-semibold text-xl tabular-nums">
            {formatNumber(account.balance, locale)}{" "}
            <span className="font-normal text-base-content/60 text-sm">{account.currency}</span>
          </span>
        ) : (
          <span className="font-semibold text-xl tabular-nums">
            {formatMoney(account.balance, account.currency, locale)}
          </span>
        )}

        {account.type === "goal" && <GoalBar account={account} />}
      </Link>

      {manage && (
        <div className="flex gap-1.5">
          <Tooltip label={t("sharing.title")}>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onShare(account)}
              aria-label={t("sharing.title")}
            >
              <Share2 className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t("common.edit")}>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onEdit(account)}
              aria-label={t("common.edit")}
            >
              <Pencil className="size-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t("common.delete")}>
            <button
              type="button"
              className="btn btn-ghost btn-xs text-error"
              onClick={() => onDelete(account)}
              aria-label={t("common.delete")}
            >
              <Trash2 className="size-3.5" />
            </button>
          </Tooltip>
        </div>
      )}
    </article>
  );
}

export default function AccountsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [sharing, setSharing] = useState<Account | null>(null);

  const base = user?.base_currency ?? "USD";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAccounts(await api<Account[]>("/accounts"));
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(account: Account) {
    setEditing(account);
    setFormOpen(true);
  }

  async function remove(account: Account) {
    const confirmed = await confirm({ description: t("accounts.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/accounts/${account.id}`, { method: "DELETE" });
      toast.success(t("common.saved"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("nav.accounts")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("common.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : accounts.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("accounts.empty")}</p>
      ) : (
        GROUPS.map((group) => {
          const items = accounts.filter((account) => group.types.includes(account.type));
          if (items.length === 0) return null;
          return (
            <section key={group.key} className="flex flex-col gap-3">
              <h2 className="font-semibold font-serif text-lg">{t(group.title)}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((account) => (
                  <AccountCard
                    key={account.id}
                    account={account}
                    onEdit={openEdit}
                    onDelete={remove}
                    onShare={setSharing}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}

      <AccountFormModal
        open={formOpen}
        account={editing}
        baseCurrency={base}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />

      <ShareModal
        open={sharing !== null}
        entityType="account"
        entityId={sharing?.id ?? null}
        entityLabel={sharing?.name}
        editable={sharing ? canManage(sharing) : true}
        onClose={() => setSharing(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}
