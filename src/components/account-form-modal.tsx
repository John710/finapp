"use client";

/**
 * FinApp web — the create/edit window of an account.
 *
 * The API body carries the name, the type, the currency, the balance, the colour, the icon and (for
 * a savings goal) the target. The sort order is not part of that body — the backend computes the
 * position of a new account and keeps it on an update — so a changed position is sent to
 * `POST /accounts/reorder` right after the account itself is saved.
 */

import { type FormEvent, useEffect, useState } from "react";
import { ACCOUNT_ICON_NAMES, ACCOUNT_ICONS } from "@/components/account-icon";
import { ColorPicker } from "@/components/color-picker";
import { FormField } from "@/components/form-field";
import { IconPicker } from "@/components/icon-picker";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import { useT } from "@/i18n/client";
import { ACCOUNT_TYPES, type Account, type AccountType } from "@/lib/accounts";
import { api } from "@/lib/api";

const DEFAULT_COLOR = "#10b981";

interface FormState {
  name: string;
  type: AccountType;
  currency: string;
  balance: string;
  color: string;
  icon: string;
  targetAmount: string;
  sortOrder: string;
  isArchived: boolean;
}

function emptyForm(currency: string): FormState {
  return {
    name: "",
    type: "card",
    currency,
    balance: "0",
    color: DEFAULT_COLOR,
    icon: "",
    targetAmount: "0",
    sortOrder: "0",
    isArchived: false,
  };
}

function formOf(account: Account): FormState {
  return {
    name: account.name,
    type: account.type,
    currency: account.currency,
    balance: String(account.balance ?? 0),
    color: account.color ?? DEFAULT_COLOR,
    icon: account.icon ?? "",
    targetAmount: String(account.target_amount ?? 0),
    sortOrder: String(account.sort_order ?? 0),
    isArchived: Boolean(account.is_archived),
  };
}

/** Positions are absolute, so one entry is enough to move the account. */
async function reorder(id: number, sortOrder: number): Promise<void> {
  await api("/accounts/reorder", {
    method: "POST",
    body: { orders: [{ id, sort_order: sortOrder }] },
  });
}

export function AccountFormModal({
  open,
  account,
  baseCurrency,
  onClose,
  onSaved,
}: {
  open: boolean;
  account: Account | null;
  baseCurrency: string;
  onClose: () => void;
  onSaved: (saved: Account) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => emptyForm(baseCurrency));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The window is reused: it is filled from the account it is opened for (or left empty).
  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(account ? formOf(account) : emptyForm(baseCurrency));
  }, [open, account, baseCurrency]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const name = form.name.trim();
    const currency = form.currency.trim().toUpperCase();
    if (!name || !currency) return;

    setSaving(true);
    setError(null);

    const body: Record<string, unknown> = {
      name,
      type: form.type,
      currency,
      balance: Number(form.balance) || 0,
      color: form.color,
      // An empty string clears the icon (the API takes a string, not null).
      icon: form.icon,
    };
    if (form.type === "goal") body.target_amount = Number(form.targetAmount) || 0;

    const order = Number(form.sortOrder);

    try {
      let saved: Account;
      if (account) {
        saved = await api<Account>(`/accounts/${account.id}`, {
          method: "PATCH",
          body: { ...body, is_archived: form.isArchived },
        });
        if (Number.isFinite(order) && order !== Number(account.sort_order)) {
          await reorder(account.id, order);
        }
      } else {
        saved = await api<Account>("/accounts", { method: "POST", body });
        // 0 keeps the position the backend picked (the end of the type).
        if (Number.isFinite(order) && order > 0) {
          await reorder(saved.id, order);
        }
      }
      toast.success(t("common.saved"));
      onSaved(saved);
      onClose();
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} title={account ? t("common.edit") : t("common.add")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t("common.name")}>
          <input
            className="input w-full"
            value={form.name}
            onChange={(event) => update("name", event.target.value)}
            maxLength={100}
            required
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t("common.type")}>
            <select
              className="select w-full"
              value={form.type}
              onChange={(event) => update("type", event.target.value as AccountType)}
            >
              {ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`accounts.types.${type}`)}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("common.currency")}>
            <input
              className="input w-full uppercase"
              value={form.currency}
              onChange={(event) => update("currency", event.target.value.toUpperCase())}
              maxLength={10}
              required
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={
              form.type === "crypto" ? t("accounts.coin_amount") : t("accounts.initial_balance")
            }
          >
            <input
              className="input w-full tabular-nums"
              type="number"
              step={form.type === "crypto" ? "0.00000001" : "0.01"}
              value={form.balance}
              onChange={(event) => update("balance", event.target.value)}
            />
          </FormField>
          <FormField label={t("accounts.sort_order")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              min={0}
              value={form.sortOrder}
              onChange={(event) => update("sortOrder", event.target.value)}
            />
          </FormField>
        </div>

        {form.type === "goal" && (
          <FormField label={t("accounts.target_amount")}>
            <input
              className="input w-full tabular-nums"
              type="number"
              step="0.01"
              value={form.targetAmount}
              onChange={(event) => update("targetAmount", event.target.value)}
              required
            />
          </FormField>
        )}

        <ColorPicker
          label={t("accounts.color")}
          value={form.color}
          onChange={(color) => update("color", color)}
        />

        <IconPicker
          label={t("accounts.icon")}
          names={ACCOUNT_ICON_NAMES}
          icons={ACCOUNT_ICONS}
          value={form.icon || null}
          onChange={(name) => update("icon", name)}
        />

        {account && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={form.isArchived}
              onChange={(event) => update("isArchived", event.target.checked)}
            />
            {t("accounts.archived")}
          </label>
        )}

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
