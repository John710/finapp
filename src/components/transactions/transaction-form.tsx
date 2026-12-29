"use client";

/**
 * FinApp web — the window that creates and edits a transaction.
 *
 * One form for both: it opens empty, or filled in with the row that was clicked. The type decides
 * the rest — a transfer carries the account it moves money to instead of a category, everything
 * else carries a category instead of a target. Only the amount is checked here; whatever else the
 * API refuses (a missing exchange rate, a tag that vanished) is shown as it answered.
 */

import { type FormEvent, useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import type { Account, Category, Tag, Transaction } from "@/components/transactions/types";
import { useT } from "@/i18n/client";
import { api } from "@/lib/api";
import { dayOf } from "@/lib/format";
import { cn } from "@/lib/utils";

const TYPES = ["expense", "income", "transfer"] as const;
type TransactionType = (typeof TYPES)[number];

const TYPE_KEY: Record<TransactionType, string> = {
  expense: "categories.types.expense",
  income: "categories.types.income",
  transfer: "transactions.types.transfer",
};

/** Today as the date input wants it: the local day, not UTC. */
function today(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** "1 234,56" and "1234.56" both mean the same thing to somebody typing an amount. */
function parseAmount(value: string): number {
  return Number(value.replace(/\s/g, "").replace(",", "."));
}

/** The amount as the form shows it: the fraction the API sent, never in scientific notation. */
function amountText(value: string | number): string {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return "";
  return number.toFixed(12).replace(/\.?0+$/, "");
}

interface TransactionFormProps {
  /** The row being edited, or null when a new one is being written. */
  editing: Transaction | null;
  initialType?: TransactionType;
  accounts: Account[];
  categories: Category[];
  tags: Tag[];
  onClose: () => void;
  /** The save went through: the screen closes the window and reloads the list. */
  onSaved: () => void;
}

export function TransactionForm({
  editing,
  initialType = "expense",
  accounts,
  categories,
  tags,
  onClose,
  onSaved,
}: TransactionFormProps) {
  const t = useT();
  const toast = useToast();

  const [type, setType] = useState<TransactionType>(editing?.type ?? initialType);
  const [amount, setAmount] = useState(editing ? amountText(editing.amount) : "");
  const [accountId, setAccountId] = useState(
    editing ? String(editing.account_id) : accounts[0] ? String(accounts[0].id) : "",
  );
  const [categoryId, setCategoryId] = useState(
    editing?.category_id ? String(editing.category_id) : "",
  );
  const [transferTo, setTransferTo] = useState(
    editing?.transfer_to_account_id ? String(editing.transfer_to_account_id) : "",
  );
  const [date, setDate] = useState(editing ? dayOf(editing.date) : today());
  const [note, setNote] = useState(editing?.note ?? "");
  const [tagIds, setTagIds] = useState<number[]>((editing?.tags ?? []).map((tag) => tag.id));
  const [pending, setPending] = useState(false);

  // The accounts may still be on their way when the window opens.
  useEffect(() => {
    if (!accountId && accounts.length > 0) setAccountId(String(accounts[0].id));
  }, [accountId, accounts]);

  // A transfer needs a target that is not the account it leaves, so the options exclude the source.
  const transferTargets = accounts.filter((account) => String(account.id) !== accountId);
  useEffect(() => {
    if (type !== "transfer") return;
    const targets = accounts.filter((account) => String(account.id) !== accountId);
    if (targets.some((account) => String(account.id) === transferTo)) return;
    setTransferTo(targets[0] ? String(targets[0].id) : "");
  }, [type, transferTo, accounts, accountId]);

  const account = accounts.find((item) => String(item.id) === accountId);
  const currency = account?.currency ?? "USD";
  const amountLabel =
    account?.type === "crypto" ? t("transactions.quantity") : t("transactions.amount");

  function toggleTag(id: number) {
    setTagIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error(t("transactions.invalid_amount"));
      return;
    }

    const body: Record<string, unknown> = {
      account_id: Number(accountId),
      amount: value,
      type,
      date,
      note,
      category_id: type === "transfer" ? null : categoryId ? Number(categoryId) : null,
      tags: tagIds,
    };
    if (type === "transfer") {
      // Left out when nothing was chosen, so the API answers with its own explanation.
      if (transferTo) body.transfer_to_account_id = Number(transferTo);
    } else {
      body.transfer_to_account_id = null;
    }

    setPending(true);
    try {
      if (editing) {
        await api(`/transactions/${editing.id}`, { method: "PATCH", body });
        toast.success(t("common.saved"));
      } else {
        await api("/transactions", { method: "POST", body });
        toast.success(t("common.created"));
      }
      onSaved();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("common.error"));
    } finally {
      setPending(false);
    }
  }

  const visibleCategories = categories.filter((category) => category.type === type);

  return (
    <Modal title={editing ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-base-content/60">{t("common.type")}</span>
          <div className="join w-full">
            {TYPES.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                className={cn(
                  "btn join-item flex-1",
                  type === value ? "btn-primary" : "btn-ghost border border-base-300",
                )}
                onClick={() => setType(value)}
              >
                {t(TYPE_KEY[value])}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{amountLabel}</span>
            <label className="input w-full">
              <span className="text-base-content/60 text-xs">{currency}</span>
              <input
                className="grow tabular-nums"
                type="text"
                inputMode="decimal"
                aria-label={amountLabel}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                required
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("transactions.date")}</span>
            <input
              className="input w-full"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("accounts.title")}</span>
            <select
              className="select w-full"
              value={accountId}
              onChange={(event) => setAccountId(event.target.value)}
              required
            >
              {accounts.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          {type === "transfer" ? (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("transactions.to_account")}</span>
              <select
                className="select w-full"
                value={transferTo}
                onChange={(event) => setTransferTo(event.target.value)}
              >
                {transferTargets.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("categories.title")}</span>
              <select
                className="select w-full"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">{t("categories.uncategorized")}</option>
                {visibleCategories.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-base-content/60">{t("transactions.note")}</span>
          <textarea
            className="textarea w-full"
            rows={3}
            placeholder={t("transactions.note_placeholder")}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <div className="flex flex-col gap-2 text-sm">
          <span className="text-base-content/60">{t("tags.title")}</span>
          {tags.length === 0 ? (
            <span className="text-base-content/60 text-xs">{t("tags.empty")}</span>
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

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? t("common.loading") : t("common.save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
