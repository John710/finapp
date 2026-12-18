"use client";

/**
 * FinApp web — the sharing window of one entity.
 *
 * An account, a budget, a debt or a recurring rule can be shared with the whole family, with named
 * people, or with both; every share carries `view` or `edit`. The API stores the whole
 * configuration in one call (`PUT /shares/:type/:id` replaces whatever was there), so the window
 * keeps the changes locally and writes them together when the person saves.
 *
 * Only the owner may read or change a share list: the API answers 404 to everybody else, and the
 * screens offer the "Share" action only on the rows the reader owns. `editable` is therefore the
 * owner's flag — it hides the controls when the window is opened without it.
 */

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import { Skeleton } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useT } from "@/i18n/client";

/** The four shareable entities, exactly as the API names them. */
export type ShareEntityType = "account" | "budget" | "debt" | "recurring";

export type SharePermission = "view" | "edit";

/** The two rights a share can carry, in the order the selects show them. */
const PERMISSIONS: SharePermission[] = ["view", "edit"];

/** One named person a share points at. */
interface ShareUser {
  id: number;
  login: string;
  permission: SharePermission;
}

/** What `GET /shares/:entityType/:entityId` answers: the family right and the named people. */
interface ShareState {
  family: SharePermission | null;
  users: ShareUser[];
}

/** One entry of the user picker (`GET /users/directory`). */
interface DirectoryUser {
  id: number;
  login: string;
}

export function ShareModal({
  open,
  entityType,
  entityId,
  entityLabel,
  editable = true,
  onClose,
  onSaved,
}: {
  open: boolean;
  entityType: ShareEntityType;
  entityId: number | null;
  /** The name of the entity, shown under the title so the window says what it is about. */
  entityLabel?: string;
  /** Whether the reader owns the entity; a window opened without it is read-only. */
  editable?: boolean;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [familyOn, setFamilyOn] = useState(false);
  const [familyPermission, setFamilyPermission] = useState<SharePermission>("edit");
  const [userShares, setUserShares] = useState<ShareUser[]>([]);
  const [pickedId, setPickedId] = useState("");
  const [pickedPermission, setPickedPermission] = useState<SharePermission>("view");

  // The window is reused for another row: it re-reads the state every time it opens.
  useEffect(() => {
    if (!open || !entityId) return;
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const [state, users] = await Promise.all([
          api<ShareState>(`/shares/${entityType}/${entityId}`),
          api<DirectoryUser[]>("/users/directory"),
        ]);
        if (!active) return;
        setDirectory(users);
        setFamilyOn(Boolean(state.family));
        setFamilyPermission(state.family ?? "edit");
        setUserShares(state.users);
        setPickedId("");
        setPickedPermission("view");
      } catch (err) {
        if (active) setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, entityType, entityId, t]);

  // The people who are not on the list yet: somebody already added is not offered twice.
  const addable = directory.filter((user) => !userShares.some((share) => share.id === user.id));

  function addUser() {
    const picked = addable.find((user) => String(user.id) === pickedId);
    if (!picked) return;
    setUserShares((previous) => [
      ...previous,
      { id: picked.id, login: picked.login, permission: pickedPermission },
    ]);
    setPickedId("");
    setPickedPermission("view");
  }

  function removeUser(id: number) {
    setUserShares((previous) => previous.filter((share) => share.id !== id));
  }

  function setPermission(id: number, permission: SharePermission) {
    setUserShares((previous) =>
      previous.map((share) => (share.id === id ? { ...share, permission } : share)),
    );
  }

  async function save() {
    if (!entityId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/shares/${entityType}/${entityId}`, {
        method: "PUT",
        body: {
          family: familyOn ? familyPermission : null,
          users: userShares.map((share) => ({ id: share.id, permission: share.permission })),
        },
      });
      toast.success(t("common.saved"));
      onSaved?.();
      onClose();
    } catch (err) {
      setError((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSaving(false);
    }
  }

  const privateEntity = !familyOn && userShares.length === 0;

  return (
    <Modal open={open} title={t("sharing.title")} onClose={onClose}>
      {entityLabel && <p className="truncate text-base-content/60 text-sm">{entityLabel}</p>}

      {loading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-5 w-3/5" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* The whole family, with one right for everybody. */}
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={familyOn}
                disabled={!editable}
                onChange={(event) => setFamilyOn(event.target.checked)}
              />
              {t("sharing.family")}
            </label>
            {familyOn && (
              <select
                className="select select-sm w-32"
                aria-label={t("sharing.permission")}
                value={familyPermission}
                disabled={!editable}
                onChange={(event) => setFamilyPermission(event.target.value as SharePermission)}
              >
                {PERMISSIONS.map((permission) => (
                  <option key={permission} value={permission}>
                    {t(`sharing.${permission}`)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* The named people, each with their own right. */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("sharing.users")}</span>

            {userShares.length > 0 && (
              <ul className="divide-y divide-base-300 rounded-field border border-base-300">
                {userShares.map((share) => (
                  <li key={share.id} className="flex items-center justify-between px-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {share.login}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      <select
                        className="select select-xs w-28"
                        aria-label={t("sharing.permission_for", { user: share.login })}
                        value={share.permission}
                        disabled={!editable}
                        onChange={(event) =>
                          setPermission(share.id, event.target.value as SharePermission)
                        }
                      >
                        {PERMISSIONS.map((permission) => (
                          <option key={permission} value={permission}>
                            {t(`sharing.${permission}`)}
                          </option>
                        ))}
                      </select>
                      {editable && (
                        <Tooltip label={t("common.delete")}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs text-error"
                            aria-label={t("common.delete")}
                            onClick={() => removeUser(share.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </Tooltip>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {editable && (
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <FormField label={t("sharing.pick_user")}>
                    <select
                      className="select w-full"
                      value={pickedId}
                      onChange={(event) => setPickedId(event.target.value)}
                    >
                      <option value="" disabled>
                        {t("sharing.pick_user")}
                      </option>
                      {addable.map((user) => (
                        <option key={user.id} value={String(user.id)}>
                          {user.login}
                        </option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <select
                  className="select w-28"
                  aria-label={t("sharing.permission")}
                  value={pickedPermission}
                  onChange={(event) => setPickedPermission(event.target.value as SharePermission)}
                >
                  {PERMISSIONS.map((permission) => (
                    <option key={permission} value={permission}>
                      {t(`sharing.${permission}`)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!pickedId}
                  onClick={addUser}
                >
                  <Plus className="size-4" />
                  {t("common.add")}
                </button>
              </div>
            )}
          </div>

          {privateEntity && (
            <p className="rounded-field bg-base-200 px-3 py-2 text-base-content/60 text-xs">
              {t("sharing.private")}
            </p>
          )}

          {error && <p className="text-error text-sm">{error}</p>}

          {editable && (
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                {t("common.cancel")}
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
                {saving ? t("common.loading") : t("common.save")}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
