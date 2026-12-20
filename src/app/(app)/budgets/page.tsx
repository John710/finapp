"use client";

/**
 * FinApp web — the budgets.
 *
 * One request (`GET /budgets`) brings the whole list: every budget with the money spent in its
 * current period and the percentage that is of its limit, both already converted into the budget's
 * own currency by the API. A budget targets a category, a set of tags, or both, so the card shows
 * the chips it is built from and the create/edit window is one form for the two cases.
 */

import { Pencil, Plus, Share2, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useAuth } from "@/components/providers/auth-provider";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ShareModal } from "@/components/share-modal";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import type { Category, Tag } from "@/components/transactions/types";
import { useI18n, useT } from "@/i18n/client";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/format";
import { useLookups } from "@/lib/use-lookups";
import { cn } from "@/lib/utils";

const PERIODS = ["month", "week"] as const;
type Period = (typeof PERIODS)[number];

interface BudgetTag {
  id: number;
  name: string;
  color: string | null;
}

/** A budget as `GET /budgets` returns it, with the period's progress the API computed. */
interface Budget {
  id: number;
  category_id: number | null;
  amount: string | number;
  currency: string;
  period: Period;
  category_name?: string | null;
  category_color?: string | null;
  /** The login of the person who shared the budget; null for one's own. */
  owner_login?: string | null;
  is_shared?: boolean;
  tags: BudgetTag[];
  spent: number;
  progress: number;
}

/** "1 234,56" and "1234.56" both mean the same amount to somebody typing it. */
function parseAmount(value: string): number {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

/** The amount as the form shows it: no trailing zeros, never in scientific notation. */
function amountText(value: string | number): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "";
  return amount.toFixed(12).replace(/\.?0+$/, "");
}

/** How close the period is to its limit: green while there is room, then amber, then red. */
function tone(progress: number): { text: string; bar: string } {
  if (progress >= 100) return { text: "text-error", bar: "bg-error" };
  if (progress >= 80) return { text: "text-warning", bar: "bg-warning" };
  return { text: "text-primary", bar: "bg-primary" };
}

function BudgetCard({
  budget,
  onEdit,
  onDelete,
  onShare,
}: {
  budget: Budget;
  onEdit: (budget: Budget) => void;
  onDelete: (budget: Budget) => void;
  onShare: (budget: Budget) => void;
}) {
  const { t, locale } = useI18n();
  // A shared budget belongs to somebody else: only its owner may change or delete it.
  const manage = !budget.owner_login;
  const colors = tone(budget.progress);
  const amount = Number(budget.amount);
  const remaining = amount - budget.spent;

  return (
    <article className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {budget.category_name && (
            <span
              className="rounded-field px-2 py-0.5 font-medium text-xs"
              style={{
                backgroundColor: `${budget.category_color ?? "#64748b"}20`,
                color: budget.category_color ?? "#64748b",
              }}
            >
              {budget.category_name}
            </span>
          )}
          {budget.tags.map((tag) => (
            <span
              key={tag.id}
              className="rounded-field px-2 py-0.5 font-medium text-xs"
              style={{
                backgroundColor: `${tag.color ?? "#94a3b8"}20`,
                color: tag.color ?? "#94a3b8",
              }}
            >
              #{tag.name}
            </span>
          ))}
        </div>
        <span className="shrink-0 whitespace-nowrap text-base-content/60 text-xs">
          {t(`budgets.period_${budget.period}`)}
        </span>
      </div>

      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="tabular-nums">
          {formatMoney(budget.spent, budget.currency, locale)} /{" "}
          {formatMoney(amount, budget.currency, locale)}
        </span>
        <span className={cn("font-medium tabular-nums", colors.text)}>{budget.progress}%</span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-base-200">
        <div
          className={cn("h-full rounded-full", colors.bar)}
          style={{ width: `${Math.min(budget.progress, 100)}%` }}
        />
      </div>

      <p className={cn("text-xs", colors.text)}>
        {budget.progress >= 100
          ? t("budgets.exceeded")
          : budget.progress >= 80
            ? t("budgets.warning")
            : `${t("budgets.remaining")}: ${formatMoney(remaining, budget.currency, locale)}`}
      </p>

      <div className="flex items-center gap-1.5">
        {budget.owner_login && <span className="text-primary text-xs">@{budget.owner_login}</span>}
        {budget.is_shared && (
          <Tooltip label={t("sharing.shared_badge")}>
            <Share2 className="size-3.5 text-primary" />
          </Tooltip>
        )}
        <span className="flex-1" />
        {manage && (
          <>
            <Tooltip label={t("sharing.title")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onShare(budget)}
                aria-label={t("sharing.title")}
              >
                <Share2 className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t("common.edit")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onEdit(budget)}
                aria-label={t("common.edit")}
              >
                <Pencil className="size-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t("common.delete")}>
              <button
                type="button"
                className="btn btn-ghost btn-xs text-error"
                onClick={() => onDelete(budget)}
                aria-label={t("common.delete")}
              >
                <Trash2 className="size-3.5" />
              </button>
            </Tooltip>
          </>
        )}
      </div>
    </article>
  );
}

function BudgetFormModal({
  open,
  budget,
  categories,
  tags,
  baseCurrency,
  onClose,
  onSaved,
}: {
  open: boolean;
  budget: Budget | null;
  categories: Category[];
  tags: Tag[];
  baseCurrency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [categoryId, setCategoryId] = useState("");
  const [tagIds, setTagIds] = useState<number[]>([]);
  const [amount, setAmount] = useState("0");
  const [currency, setCurrency] = useState(baseCurrency);
  const [period, setPeriod] = useState<Period>("month");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The window is reused: it is filled from the budget it is opened for (or left empty).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setCategoryId(budget?.category_id ? String(budget.category_id) : "");
    setTagIds((budget?.tags ?? []).map((tag) => tag.id));
    setAmount(budget ? amountText(budget.amount) : "0");
    setCurrency(budget?.currency ?? baseCurrency);
    setPeriod(budget?.period ?? "month");
  }, [open, budget, baseCurrency]);

  // A budget only ever counts expenses, so only expense categories are offered.
  const expenseCategories = categories.filter((category) => category.type === "expense");

  function toggleTag(id: number) {
    setTagIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!categoryId && tagIds.length === 0) {
      toast.error(t("budgets.target_required"));
      return;
    }
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("transactions.invalid_amount"));
      return;
    }

    setSaving(true);
    setError(null);

    const body = {
      category_id: categoryId ? Number(categoryId) : null,
      tag_ids: tagIds,
      amount: value,
      currency: currency.trim().toUpperCase(),
      period,
    };

    try {
      if (budget) {
        await api(`/budgets/${budget.id}`, { method: "PATCH", body });
      } else {
        await api("/budgets", { method: "POST", body });
      }
      toast.success(t("common.saved"));
      onSaved();
      onClose();
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={budget ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <FormField label={t("categories.title")}>
            <select
              className="select w-full"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              <option value="">{t("budgets.no_category")}</option>
              {expenseCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </FormField>
          <span className="text-base-content/60 text-xs">{t("budgets.target_hint")}</span>
        </div>

        <div className="flex flex-col gap-2 text-sm">
          <span className="text-base-content/60">{t("tags.title")}</span>
          {tags.length === 0 ? (
            <span className="text-base-content/60 text-xs">{t("tags.empty_list")}</span>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const on = tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={on}
                    className={cn(
                      "btn btn-xs rounded-full",
                      on ? "btn-primary" : "btn-ghost border border-base-300",
                    )}
                    onClick={() => toggleTag(tag.id)}
                  >
                    {tag.color && (
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: tag.color }}
                      />
                    )}
                    {tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("budgets.amount")}>
            <input
              className="input w-full tabular-nums"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </FormField>
          <FormField label={t("common.currency")}>
            <input
              className="input w-full uppercase"
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
              maxLength={10}
              required
            />
          </FormField>
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-base-content/60 text-sm">{t("budgets.period")}</legend>
          <div className="flex gap-1 rounded-field bg-base-200 p-1">
            {PERIODS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
                className={cn(
                  "flex-1 rounded-selector py-1.5 text-sm transition-colors",
                  period === value ? "bg-base-100 font-medium shadow-sm" : "text-base-content/60",
                )}
              >
                {t(`budgets.period_${value}`)}
              </button>
            ))}
          </div>
        </fieldset>

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t("common.loading") : t("common.save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function BudgetsPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const { categories, tags } = useLookups();

  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [sharing, setSharing] = useState<Budget | null>(null);

  const base = user?.base_currency ?? "USD";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBudgets(await api<Budget[]>("/budgets"));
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

  function openEdit(budget: Budget) {
    setEditing(budget);
    setFormOpen(true);
  }

  async function remove(budget: Budget) {
    const confirmed = await confirm({ description: t("common.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/budgets/${budget.id}`, { method: "DELETE" });
      toast.success(t("common.deleted"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("budgets.title")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("common.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : budgets.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("budgets.empty")}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {budgets.map((budget) => (
            <BudgetCard
              key={budget.id}
              budget={budget}
              onEdit={openEdit}
              onDelete={(item) => void remove(item)}
              onShare={setSharing}
            />
          ))}
        </div>
      )}

      <BudgetFormModal
        open={formOpen}
        budget={editing}
        categories={categories}
        tags={tags}
        baseCurrency={base}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />

      <ShareModal
        open={sharing !== null}
        entityType="budget"
        entityId={sharing?.id ?? null}
        entityLabel={sharing?.category_name ?? t("budgets.title")}
        editable={sharing ? !sharing.owner_login : true}
        onClose={() => setSharing(null)}
        onSaved={() => void load()}
      />
    </div>
  );
}
