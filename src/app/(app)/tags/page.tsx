"use client";

/**
 * FinApp web — the tags.
 *
 * Tags are global (every user of the instance shares them) and only an administrator may rename or
 * delete one. `GET /tags` also returns how many transactions carry each tag, counting only the
 * ledgers the caller can see.
 */

import { Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ColorPicker } from "@/components/color-picker";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { useT } from "@/i18n/client";

const DEFAULT_COLOR = "#7c6fde";

interface Tag {
  id: number;
  name: string;
  color: string | null;
  transaction_count?: number;
}

function TagFormModal({
  open,
  tag,
  onClose,
  onSaved,
}: {
  open: boolean;
  tag: Tag | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [name, setName] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName(tag?.name ?? "");
    setColor(tag?.color ?? DEFAULT_COLOR);
  }, [open, tag]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    setError(null);
    try {
      const body = { name: trimmed, color };
      if (tag) {
        await api(`/tags/${tag.id}`, { method: "PATCH", body });
      } else {
        await api("/tags", { method: "POST", body });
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
    <Modal open={open} title={tag ? t("tags.edit") : t("tags.add")} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <FormField label={t("tags.name")}>
          <input
            className="input w-full"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            required
          />
        </FormField>

        <ColorPicker label={t("tags.color")} value={color} onChange={setColor} />

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
            {saving ? t("common.loading") : t("common.save")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function TagsPage() {
  const t = useT();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = user?.role === "admin";

  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Tag | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTags(await api<Tag[]>("/tags"));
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

  function openEdit(tag: Tag) {
    setEditing(tag);
    setFormOpen(true);
  }

  async function remove(tag: Tag) {
    const confirmed = await confirm({ description: t("common.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/tags/${tag.id}`, { method: "DELETE" });
      toast.success(t("common.saved"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("tags.title")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("tags.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : tags.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-box border border-base-300 bg-base-100 p-10 text-center">
          <h2 className="font-semibold font-serif text-lg">{t("tags.empty")}</h2>
          <p className="text-base-content/60 text-sm">{t("tags.empty_desc")}</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tags.map((tag) => (
            <div
              key={tag.id}
              className="flex items-center gap-3 rounded-box border border-base-300 bg-base-100 p-4"
            >
              <span
                className="size-4 shrink-0 rounded-full"
                style={{ backgroundColor: tag.color ?? "#94a3b8" }}
              />
              <span className="min-w-0 flex-1 truncate font-medium text-sm">{tag.name}</span>
              <Tooltip label={t("tags.transaction_count")}>
                <span className="badge badge-ghost badge-sm tabular-nums">
                  {tag.transaction_count ?? 0}
                </span>
              </Tooltip>
              {isAdmin && (
                <span className="flex shrink-0 gap-0.5">
                  <Tooltip label={t("common.edit")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => openEdit(tag)}
                      aria-label={t("common.edit")}
                    >
                      <Pencil className="size-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip label={t("common.delete")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs text-error"
                      onClick={() => void remove(tag)}
                      aria-label={t("common.delete")}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </Tooltip>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <TagFormModal
        open={formOpen}
        tag={editing}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />
    </div>
  );
}
