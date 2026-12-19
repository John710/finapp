"use client";

/**
 * FinApp web — the auto-categorization rules.
 *
 * A rule is said once ("anything from ПЯТЁРОЧКА is Food") and every imported row is filed by it, so
 * this screen is a list of small programs: each one shows what it does in a line, a switch, a
 * priority and the buttons to edit or delete it. Below the list sit the rule packs — ready-made
 * sets a person installs in one click — and the window that writes a rule can check it against a
 * sample bank description before it is saved.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { RuleFormModal } from "@/components/rules/rule-form-modal";
import { type PackRule, type Rule, type RulePack, ruleSummary } from "@/components/rules/types";
import { SkeletonRows } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/client";
import { useLookups } from "@/lib/use-lookups";

/** The priority of a rule as a small editable number; it commits on blur or Enter. */
function PriorityInput({
  rule,
  disabled,
  onCommit,
}: {
  rule: Rule;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(String(rule.priority));

  useEffect(() => {
    setValue(String(rule.priority));
  }, [rule.priority]);

  function commit() {
    const next = Number(value);
    if (!Number.isFinite(next) || next === rule.priority) {
      setValue(String(rule.priority));
      return;
    }
    onCommit(next);
  }

  return (
    <input
      className="input input-xs w-16 tabular-nums"
      type="number"
      aria-label={t("rules.priority")}
      disabled={disabled}
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export default function RulesPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const { accounts, categories, tags } = useLookups();

  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [packs, setPacks] = useState<RulePack[]>([]);
  const [installing, setInstalling] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ pack: RulePack; rules: PackRule[] } | null>(null);

  const lookups = { accounts, categories, tags };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRules(await api<Rule[]>("/rules"));
      setError(null);
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadPacks = useCallback(async () => {
    try {
      setPacks(await api<RulePack[]>("/rules/packs"));
    } catch {
      // A pack list that cannot be read simply leaves the section empty; the list above stands.
      setPacks([]);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadPacks();
  }, [load, loadPacks]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function openEdit(rule: Rule) {
    setEditing(rule);
    setFormOpen(true);
  }

  /** A write that only moves one field: the row is locked while it runs. */
  const patch = useCallback(
    async (rule: Rule, body: Record<string, unknown>, message: string) => {
      if (busy !== null) return;
      setBusy(rule.id);
      try {
        await api(`/rules/${rule.id}`, { method: "PATCH", body });
        toast.success(message);
        await load();
      } catch (err) {
        toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        setBusy(null);
      }
    },
    [busy, toast, load, t],
  );

  function toggleActive(rule: Rule) {
    void patch(rule, { is_active: !rule.is_active }, t("common.saved"));
  }

  function setPriority(rule: Rule, priority: number) {
    void patch(rule, { priority }, t("common.saved"));
  }

  async function remove(rule: Rule) {
    const agreed = await confirm({ description: t("common.confirm_delete"), danger: true });
    if (!agreed) return;
    try {
      await api(`/rules/${rule.id}`, { method: "DELETE" });
      toast.success(t("common.deleted"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function install(pack: RulePack) {
    if (installing !== null) return;
    setInstalling(pack.key);
    try {
      const answer = await api<{ created: number; missingCategories: string[] }>(
        `/rules/packs/${pack.key}/install`,
        { method: "POST" },
      );
      toast.success(t("rules.install_done", { count: answer.created }));
      if (answer.missingCategories.length > 0) {
        toast.warning(t("rules.install_missing", { list: answer.missingCategories.join(", ") }));
      }
      await Promise.all([load(), loadPacks()]);
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setInstalling(null);
    }
  }

  async function viewPack(pack: RulePack) {
    try {
      setViewing({ pack, rules: await api<PackRule[]>(`/rules/packs/${pack.key}`) });
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-semibold font-serif text-2xl">{t("rules.title")}</h1>
          <p className="text-base-content/60 text-sm">{t("rules.desc")}</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("rules.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonRows rows={6} />
      ) : rules.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("rules.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-box border border-base-300 bg-base-100 p-4",
                !rule.is_active && "opacity-60",
              )}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{rule.name}</span>
                <span className="truncate text-base-content/60 text-sm">
                  {ruleSummary(rule, t, lookups)}
                </span>
              </span>

              <span className="flex shrink-0 items-center gap-1.5 text-xs">
                <span className="text-base-content/60">{t("rules.priority")}</span>
                <PriorityInput
                  rule={rule}
                  disabled={busy === rule.id}
                  onCommit={(value) => setPriority(rule, value)}
                />
              </span>

              <Tooltip label={t("rules.toggle_active")}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={rule.is_active}
                  aria-label={t("rules.toggle_active")}
                  disabled={busy === rule.id}
                  onClick={() => toggleActive(rule)}
                  className={cn(
                    "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                    rule.is_active ? "bg-primary" : "bg-base-300",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 size-4 rounded-full bg-base-100 shadow transition-all",
                      rule.is_active ? "right-1" : "left-1",
                    )}
                  />
                </button>
              </Tooltip>

              <span className="flex shrink-0 items-center gap-0.5">
                <Tooltip label={t("common.edit")}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-square"
                    aria-label={t("common.edit")}
                    onClick={() => openEdit(rule)}
                  >
                    <Pencil className="size-4" />
                  </button>
                </Tooltip>
                <Tooltip label={t("common.delete")}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-square text-error"
                    aria-label={t("common.delete")}
                    onClick={() => void remove(rule)}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </Tooltip>
              </span>
            </li>
          ))}
        </ul>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-semibold font-serif text-lg">{t("rules.packs")}</h2>
          <p className="text-base-content/60 text-sm">{t("rules.packs_desc")}</p>
        </div>

        {packs.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("rules.packs_empty")}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {packs.map((pack) => (
              <article
                key={pack.key}
                className="flex flex-col gap-2 rounded-box border border-base-300 bg-base-100 p-4"
              >
                <span className="font-medium">{pack.name}</span>
                <span className="text-base-content/60 text-sm">{pack.description}</span>
                <span className="text-base-content/50 text-xs">
                  {t("rules.pack_count", { count: pack.rules })}
                </span>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void viewPack(pack)}
                  >
                    {t("rules.view")}
                  </button>
                  {pack.installed ? (
                    <button type="button" className="btn btn-sm" disabled>
                      {t("rules.installed")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={installing === pack.key}
                      onClick={() => void install(pack)}
                    >
                      {installing === pack.key ? t("common.loading") : t("rules.install")}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <RuleFormModal
        open={formOpen}
        rule={editing}
        accounts={accounts}
        categories={categories}
        tags={tags}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />

      <Modal
        open={viewing !== null}
        size="lg"
        title={viewing ? viewing.pack.name : t("rules.packs")}
        onClose={() => setViewing(null)}
      >
        {viewing && viewing.rules.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("rules.pack_rules_empty")}</p>
        ) : (
          <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto">
            {viewing?.rules.map((rule, index) => (
              <li
                // A pack rule carries no id, and two rules of a pack are not the same row.
                // biome-ignore lint/suspicious/noArrayIndexKey: pack rules have no id
                key={index}
                className="flex flex-col gap-1 rounded-field border border-base-300 p-3"
              >
                <span className="font-medium text-sm">{rule.name}</span>
                <span className="text-base-content/60 text-xs">
                  {ruleSummary(rule, t, lookups)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
