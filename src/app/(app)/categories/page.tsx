"use client";

/**
 * FinApp web — the categories.
 *
 * Categories are global (every user of the instance shares them) and only an administrator may
 * change one, so the edit and delete buttons are hidden for everybody else. The list comes from
 * `GET /categories` and is grouped by the two types the API knows: income and expense.
 */

import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { CATEGORY_ICON_NAMES, CATEGORY_ICONS, CategoryIcon } from "@/components/category-icon";
import { ColorPicker } from "@/components/color-picker";
import { FormField } from "@/components/form-field";
import { IconPicker } from "@/components/icon-picker";
import { Modal } from "@/components/modal";
import { useAuth } from "@/components/providers/auth-provider";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonCards } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { useT } from "@/i18n/client";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const DEFAULT_COLOR = "#f43f5e";
const TYPES = ["expense", "income"] as const;

type CategoryType = (typeof TYPES)[number];

interface Category {
  id: number;
  name: string;
  type: CategoryType;
  color: string | null;
  icon: string | null;
  icon_custom: string | null;
  parent_id: number | null;
}

interface CategoryFormState {
  name: string;
  type: CategoryType;
  color: string;
  icon: string;
  iconCustom: string;
  parentId: string;
}

function emptyForm(): CategoryFormState {
  return {
    name: "",
    type: "expense",
    color: DEFAULT_COLOR,
    icon: "tag",
    iconCustom: "",
    parentId: "",
  };
}

function formOf(category: Category): CategoryFormState {
  return {
    name: category.name,
    type: category.type,
    color: category.color ?? DEFAULT_COLOR,
    icon: category.icon ?? "",
    iconCustom: category.icon_custom ?? "",
    parentId: category.parent_id === null ? "" : String(category.parent_id),
  };
}

function CategoryFormModal({
  open,
  category,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  category: Category | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<CategoryFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(category ? formOf(category) : emptyForm());
  }, [open, category]);

  function update<K extends keyof CategoryFormState>(key: K, value: CategoryFormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  // The uploaded file is read as text: the API sanitizes it and stores it in `icon_custom`.
  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((previous) => ({
        ...previous,
        iconCustom: String(reader.result ?? ""),
        icon: "",
      }));
    };
    reader.readAsText(file);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const name = form.name.trim();
    if (!name) return;
    setSaving(true);
    setError(null);

    const body = {
      name,
      type: form.type,
      color: form.color,
      icon: form.icon,
      icon_custom: form.iconCustom,
      parent_id: form.parentId ? Number(form.parentId) : null,
    };

    try {
      if (category) {
        await api(`/categories/${category.id}`, { method: "PATCH", body });
      } else {
        await api("/categories", { method: "POST", body });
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

  const parentOptions = categories.filter(
    (item) => item.type === form.type && item.id !== category?.id,
  );

  return (
    <Modal open={open} title={category ? t("common.edit") : t("common.add")} onClose={onClose}>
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

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-base-content/60 text-sm">{t("common.type")}</legend>
          <div className="flex gap-1 rounded-field bg-base-200 p-1">
            {TYPES.map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={form.type === type}
                onClick={() => update("type", type)}
                className={cn(
                  "flex-1 rounded-selector py-1.5 text-sm transition-colors",
                  form.type === type ? "bg-base-100 font-medium shadow-sm" : "text-base-content/60",
                )}
              >
                {t(`categories.types.${type}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <IconPicker
            label={t("categories.icon")}
            names={CATEGORY_ICON_NAMES}
            icons={CATEGORY_ICONS}
            value={form.iconCustom ? null : form.icon || null}
            onChange={(name) =>
              setForm((previous) => ({ ...previous, icon: name, iconCustom: "" }))
            }
          />
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-field border border-base-300 border-dashed p-2.5 text-base-content/60 text-xs hover:bg-base-200"
            onClick={() => fileInput.current?.click()}
          >
            <Upload className="size-3.5" />
            {t("categories.upload_svg")}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".svg,image/svg+xml"
            className="hidden"
            onChange={onFile}
            aria-label={t("categories.upload_svg")}
          />
        </div>

        <ColorPicker
          label={t("categories.color")}
          value={form.color}
          onChange={(color) => update("color", color)}
        />

        <FormField label={t("categories.parent")}>
          <select
            className="select w-full"
            value={form.parentId}
            onChange={(event) => update("parentId", event.target.value)}
          >
            <option value="">{t("categories.no_parent")}</option>
            {parentOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </FormField>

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

export default function CategoriesPage() {
  const t = useT();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const isAdmin = user?.role === "admin";

  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCategories(await api<Category[]>("/categories"));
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

  function openEdit(category: Category) {
    setEditing(category);
    setFormOpen(true);
  }

  async function remove(category: Category) {
    const confirmed = await confirm({ description: t("common.confirm_delete"), danger: true });
    if (!confirmed) return;
    try {
      await api(`/categories/${category.id}`, { method: "DELETE" });
      toast.success(t("common.saved"));
      await load();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  function parentName(parentId: number | null): string | null {
    if (parentId === null) return null;
    return categories.find((item) => item.id === parentId)?.name ?? null;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("categories.title")}</h1>
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
          <Plus className="size-4" />
          {t("common.add")}
        </button>
      </div>

      {error && <p className="text-error text-sm">{error}</p>}

      {loading ? (
        <SkeletonCards count={6} />
      ) : categories.length === 0 ? (
        <p className="text-base-content/60 text-sm">{t("categories.empty")}</p>
      ) : (
        TYPES.map((type) => {
          const items = categories.filter((category) => category.type === type);
          if (items.length === 0) return null;
          return (
            <section key={type} className="flex flex-col gap-3">
              <h2 className="font-semibold font-serif text-lg">{t(`categories.types.${type}`)}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {items.map((category) => {
                  const parent = parentName(category.parent_id);
                  return (
                    <div
                      key={category.id}
                      className="flex items-center gap-3 rounded-box border border-base-300 bg-base-100 p-3"
                    >
                      <span
                        className="flex size-10 shrink-0 items-center justify-center rounded-field"
                        style={{
                          backgroundColor: `${category.color ?? "#64748b"}20`,
                          color: category.color ?? "#64748b",
                        }}
                      >
                        <CategoryIcon
                          icon={category.icon}
                          iconCustom={category.icon_custom}
                          className="size-5"
                        />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-sm">{category.name}</span>
                        {parent && (
                          <span className="truncate text-base-content/60 text-xs">{parent}</span>
                        )}
                      </span>
                      {isAdmin && (
                        <span className="flex shrink-0 gap-0.5">
                          <Tooltip label={t("common.edit")}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => openEdit(category)}
                              aria-label={t("common.edit")}
                            >
                              <Pencil className="size-3.5" />
                            </button>
                          </Tooltip>
                          <Tooltip label={t("common.delete")}>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs text-error"
                              onClick={() => void remove(category)}
                              aria-label={t("common.delete")}
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </Tooltip>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      <CategoryFormModal
        open={formOpen}
        category={editing}
        categories={categories}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />
    </div>
  );
}
