"use client";

/**
 * FinApp web — the settings.
 *
 * One page of sections: the profile (the avatar, the language and the base currency), the password,
 * the notifications (the browser push switch, its VAPID keys and the Shoutrrr URL), the integrations
 * (the CoinGecko key), access and the API (the two-factor authentication, the active sessions, the
 * administrator's user list), the data (the CSV export and import, and the two dangerous actions of a
 * fresh instance), the invitation links (the administrator only), the personal API tokens and the
 * calendar feed. Invitations are the only way an account is created after the first run, so their
 * section is where a new member is added.
 */

import {
  CalendarDays,
  Check,
  Copy,
  Download,
  KeyRound,
  ShieldOff,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ImportModal } from "@/components/settings/import-modal";
import { SkeletonRows } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

interface Invite {
  id: number;
  code: string;
  role: string;
  created_at: string;
  expires_at: string | null;
  used_at: string | null;
  used_by: number | null;
}

interface ApiToken {
  id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
}

interface AdminUser {
  id: number;
  login: string;
  role: string;
  created_at: string;
  totp_enabled: boolean;
}

interface Session {
  id: number;
  created_at: string;
  expires_at: string;
  is_current: boolean;
}

interface FeedToken {
  id: number;
  name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Today as the API and the date inputs want it: the local day, not UTC. */
function todayValue(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/** The colour of the two-factor marker in the administrator's user list. */
function twoFactorTone(enabled: boolean): string {
  return enabled ? "text-success text-xs" : "text-base-content/50 text-xs";
}

export default function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const admin = user?.role === "admin";

  // ── Invitations (the administrator) ────────────────────────────────────────────────────────
  const [invites, setInvites] = useState<Invite[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [inviteRole, setInviteRole] = useState("user");
  const [inviteDays, setInviteDays] = useState("7");
  const [copied, setCopied] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    if (!admin) return;
    try {
      setInvites(await api<Invite[]>("/invites"));
    } catch {
      setInvites([]);
    } finally {
      setInvitesLoading(false);
    }
  }, [admin]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  async function createInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const created = await api<Invite>("/invites", {
        method: "POST",
        body: { role: inviteRole, expires_in_days: Number(inviteDays) || 0 },
      });
      setInvites((prev) => [created, ...prev]);
      toast.success(t("common.created"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function removeInvite(invite: Invite) {
    if (!(await confirm({ description: t("common.confirm_delete"), danger: true }))) return;
    try {
      await api(`/invites/${invite.id}`, { method: "DELETE" });
      setInvites((prev) => prev.filter((item) => item.id !== invite.id));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function copyLink(invite: Invite) {
    const link = `${window.location.origin}/invite?code=${invite.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(invite.code);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      toast.error(t("errors.unexpected"));
    }
  }

  // ── API tokens ─────────────────────────────────────────────────────────────────────────────
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokensLoading, setTokensLoading] = useState(true);
  const [tokenName, setTokenName] = useState("");
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    try {
      setTokens(await api<ApiToken[]>("/users/tokens"));
    } catch {
      setTokens([]);
    } finally {
      setTokensLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  async function createToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const created = await api<ApiToken & { token: string }>("/users/tokens", {
        method: "POST",
        body: { name: tokenName },
      });
      setFreshToken(created.token);
      setTokenName("");
      await loadTokens();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function removeToken(token: ApiToken) {
    if (!(await confirm({ description: t("common.confirm_delete"), danger: true }))) return;
    try {
      await api(`/users/tokens/${token.id}`, { method: "DELETE" });
      await loadTokens();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  // ── The calendar feed (the iCal links a calendar app subscribes to) ─────────────────────────
  const [feeds, setFeeds] = useState<FeedToken[]>([]);
  const [feedsLoading, setFeedsLoading] = useState(true);
  const [feedName, setFeedName] = useState("");
  const [freshFeed, setFreshFeed] = useState<string | null>(null);

  const loadFeeds = useCallback(async () => {
    try {
      setFeeds(await api<FeedToken[]>("/recurring/feed-tokens"));
    } catch {
      setFeeds([]);
    } finally {
      setFeedsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeeds();
  }, [loadFeeds]);

  async function createFeed(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const created = await api<FeedToken & { token: string }>("/recurring/feed-tokens", {
        method: "POST",
        body: { name: feedName },
      });
      // The link carries the token, which the API shows only once.
      setFreshFeed(`${window.location.origin}/api/v1/recurring.ics?token=${created.token}`);
      setFeedName("");
      await loadFeeds();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function revokeFeed(feed: FeedToken) {
    if (!(await confirm({ description: t("common.confirm_delete"), danger: true }))) return;
    try {
      await api(`/recurring/feed-tokens/${feed.id}`, { method: "DELETE" });
      await loadFeeds();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function copyFeedLink() {
    if (!freshFeed) return;
    try {
      await navigator.clipboard.writeText(freshFeed);
      toast.success(t("settings.feed_copied"));
    } catch {
      toast.error(t("settings.feed_copy_manual"));
    }
  }

  // ── Integrations: the CoinGecko key ────────────────────────────────────────────────────────
  const [coingeckoKey, setCoingeckoKey] = useState("");
  const [coingeckoTesting, setCoingeckoTesting] = useState(false);
  const [savingCoingecko, setSavingCoingecko] = useState(false);

  const coingeckoDirty = coingeckoKey.trim() !== String(user?.coingecko_api_key ?? "");

  // The key starts from the masked preview as well.
  useEffect(() => {
    setCoingeckoKey(String(user?.coingecko_api_key ?? ""));
  }, [user]);

  async function saveCoingecko(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = coingeckoKey.trim();
    if (!key) return;
    setSavingCoingecko(true);
    try {
      await api("/users/settings", { method: "PATCH", body: { coingecko_api_key: key } });
      await reload();
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSavingCoingecko(false);
    }
  }

  async function testCoingecko() {
    setCoingeckoTesting(true);
    try {
      await api("/users/test-coingecko-key", {
        method: "POST",
        body: { coingecko_api_key: coingeckoKey.trim() },
      });
      toast.success(t("settings.coingecko_test_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("settings.coingecko_test_failed"));
    } finally {
      setCoingeckoTesting(false);
    }
  }

  // ── Data: the CSV export ───────────────────────────────────────────────────────────────────
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  /** The two actions are administrator-only and irreversible, so each asks first. */
  async function loadDemo() {
    const ok = await confirm({
      title: t("settings.load_demo"),
      description: t("settings.load_demo_confirm"),
      confirmLabel: t("settings.load"),
    });
    if (!ok) return;
    setDemoBusy(true);
    try {
      await api("/admin/load-demo", { method: "POST" });
      toast.success(t("settings.load_demo_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setDemoBusy(false);
    }
  }

  async function clearDatabase() {
    const ok = await confirm({
      title: t("settings.clear_db"),
      description: t("settings.clear_db_confirm"),
      confirmLabel: t("settings.clear"),
      danger: true,
    });
    if (!ok) return;
    setDemoBusy(true);
    try {
      await api("/admin/clear-database", { method: "POST" });
      toast.success(t("settings.clear_db_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setDemoBusy(false);
    }
  }

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const query = new URLSearchParams();
      if (exportFrom) query.set("from", exportFrom);
      if (exportTo) query.set("to", exportTo);
      const blob = await api<Blob>(`/export/csv?${query}`, { responseType: "blob" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `finapp_export_${todayValue()}.csv`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setExporting(false);
    }
  }

  // ── Access & API: the users (the administrator) ────────────────────────────────────────────
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [newLogin, setNewLogin] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newRole, setNewRole] = useState("user");
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetUser, setResetUser] = useState<AdminUser | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetting, setResetting] = useState(false);

  const loadUsers = useCallback(async () => {
    if (!admin) return;
    try {
      setUsers(await api<AdminUser[]>("/admin/users"));
    } catch {
      setUsers([]);
    } finally {
      setUsersLoading(false);
    }
  }, [admin]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingUser(true);
    try {
      await api("/admin/users", {
        method: "POST",
        body: { login: newLogin.trim(), password: newUserPassword, role: newRole },
      });
      setNewLogin("");
      setNewUserPassword("");
      await loadUsers();
      toast.success(t("common.created"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setCreatingUser(false);
    }
  }

  async function changeRole(target: AdminUser, role: string) {
    try {
      await api(`/admin/users/${target.id}`, { method: "PATCH", body: { role } });
      await loadUsers();
      // A demoted administrator loses the role on the next request; reload the session too.
      if (target.id === user?.id) await reload();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
      await loadUsers();
    }
  }

  async function submitResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetUser) return;
    setResetting(true);
    try {
      await api(`/admin/users/${resetUser.id}`, {
        method: "PATCH",
        body: { password: resetPasswordValue },
      });
      setResetUser(null);
      setResetPasswordValue("");
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setResetting(false);
    }
  }

  async function resetTwoFactor(target: AdminUser) {
    const approved = await confirm({
      description: t("settings.users_reset_2fa_confirm", { login: target.login }),
      danger: true,
    });
    if (!approved) return;
    try {
      await api(`/admin/users/${target.id}`, { method: "PATCH", body: { reset_2fa: true } });
      await loadUsers();
      if (target.id === user?.id) await reload();
      toast.success(t("settings.users_reset_2fa_done", { login: target.login }));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function removeUser(target: AdminUser) {
    const approved = await confirm({
      description: t("settings.users_delete_confirm", { login: target.login }),
      danger: true,
    });
    if (!approved) return;
    try {
      await api(`/admin/users/${target.id}`, { method: "DELETE" });
      await loadUsers();
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <h1 className="font-semibold font-serif text-2xl">{t("nav.settings")}</h1>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.integrations_title")}</h2>
        <form
          onSubmit={saveCoingecko}
          className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3"
        >
          <div>
            <p className="text-sm">{t("settings.coingecko_key")}</p>
            <p className="text-base-content/60 text-xs">{t("settings.coingecko_key_desc")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input w-full max-w-sm"
              value={coingeckoKey}
              placeholder="CG-..."
              aria-label={t("settings.coingecko_key")}
              disabled={coingeckoTesting}
              onChange={(event) => setCoingeckoKey(event.target.value)}
            />
            {coingeckoDirty ? (
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={savingCoingecko || !coingeckoKey.trim()}
              >
                {savingCoingecko ? t("common.loading") : t("common.save")}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={coingeckoTesting || !coingeckoKey.trim()}
                onClick={() => void testCoingecko()}
              >
                {coingeckoTesting ? t("common.loading") : t("settings.coingecko_test")}
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.access_title")}</h2>

        <div>
          <p className="font-medium text-sm">{t("settings.sharing_title")}</p>
          <p className="text-base-content/60 text-sm">{t("settings.sharing_desc")}</p>
        </div>

        {/* The users (the administrator) */}
        {admin && (
          <div className="flex flex-col gap-2">
            <div>
              <p className="font-medium text-sm">{t("settings.users_title")}</p>
              <p className="text-base-content/60 text-sm">{t("settings.users_desc")}</p>
            </div>

            {usersLoading ? (
              <SkeletonRows rows={3} />
            ) : users.length === 0 ? (
              <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
                {users.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm">{item.login}</span>
                        {item.role === "admin" && (
                          <span className="badge badge-primary badge-sm">
                            {t("settings.users_admin_badge")}
                          </span>
                        )}
                        {item.id === user?.id && (
                          <span className="text-base-content/50 text-xs">
                            ({t("settings.users_you")})
                          </span>
                        )}
                        <span className={twoFactorTone(item.totp_enabled)}>
                          {item.totp_enabled
                            ? t("settings.users_2fa_on")
                            : t("settings.users_2fa_off")}
                        </span>
                      </span>
                      <span className="block text-base-content/60 text-xs">
                        {t("settings.users_created")}: {formatDate(item.created_at, locale)}
                      </span>
                    </span>

                    <select
                      className="select select-sm"
                      aria-label={t("settings.invite_role")}
                      value={item.role}
                      onChange={(event) => void changeRole(item, event.target.value)}
                    >
                      <option value="user">user</option>
                      <option value="admin">admin</option>
                    </select>

                    {item.totp_enabled && (
                      <Tooltip label={t("settings.users_reset_2fa")}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-circle"
                          onClick={() => void resetTwoFactor(item)}
                        >
                          <ShieldOff className="size-4" />
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip label={t("settings.users_reset_password")}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-circle"
                        onClick={() => setResetUser(item)}
                      >
                        <KeyRound className="size-4" />
                      </button>
                    </Tooltip>
                    {item.id !== user?.id && (
                      <Tooltip label={t("common.delete")}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-circle text-error"
                          onClick={() => void removeUser(item)}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </Tooltip>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={createUser} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("auth.username")}</span>
                <input
                  className="input"
                  value={newLogin}
                  onChange={(event) => setNewLogin(event.target.value)}
                  minLength={3}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("auth.password")}</span>
                <input
                  className="input"
                  type="password"
                  value={newUserPassword}
                  onChange={(event) => setNewUserPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("settings.invite_role")}</span>
                <select
                  className="select"
                  value={newRole}
                  onChange={(event) => setNewRole(event.target.value)}
                >
                  <option value="user">user</option>
                  <option value="admin">admin</option>
                </select>
              </label>
              <button type="submit" className="btn btn-primary" disabled={creatingUser}>
                <UserPlus className="size-4" />
                {t("common.create")}
              </button>
            </form>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.data_title")}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("reports.from")}</span>
            <input
              className="input"
              type="date"
              value={exportFrom}
              onChange={(event) => setExportFrom(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("reports.to")}</span>
            <input
              className="input"
              type="date"
              value={exportTo}
              onChange={(event) => setExportTo(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={exporting}
            onClick={() => void exportCsv()}
          >
            <Download className="size-4" />
            {t("reports.export_csv")}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" />
            {t("import.title")}
          </button>
        </div>

        {/* The two dangerous actions of a fresh instance: fill it with a sample, or empty it. */}
        <div className="flex flex-wrap gap-2 border-base-300 border-t pt-4">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={demoBusy}
            onClick={() => void loadDemo()}
          >
            {demoBusy ? t("common.loading") : t("settings.load_demo")}
          </button>
          <button
            type="button"
            className="btn btn-error btn-outline btn-sm"
            disabled={demoBusy}
            onClick={() => void clearDatabase()}
          >
            {t("settings.clear_db")}
          </button>
        </div>
        <p className="text-base-content/60 text-xs">{t("settings.load_demo_desc")}</p>
        <p className="text-base-content/60 text-xs">{t("settings.clear_db_desc")}</p>
      </section>

      {admin && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold font-serif text-lg">{t("settings.invites_title")}</h2>
          <p className="text-base-content/60 text-sm">{t("settings.invites_desc")}</p>

          <form onSubmit={createInvite} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("settings.invite_role")}</span>
              <select
                className="select"
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value)}
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-base-content/60">{t("settings.invite_days")}</span>
              <input
                className="input w-24"
                type="number"
                min={0}
                max={3650}
                value={inviteDays}
                onChange={(event) => setInviteDays(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary">
              <UserPlus className="size-4" />
              {t("common.create")}
            </button>
          </form>

          {invitesLoading ? (
            <SkeletonRows rows={2} />
          ) : invites.length === 0 ? (
            <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
              {invites.map((invite) => {
                const used = Boolean(invite.used_at);
                const expired =
                  !used && invite.expires_at ? new Date(invite.expires_at) < new Date() : false;
                return (
                  <li key={invite.id} className="flex items-center gap-2 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs">{invite.code}</span>
                      <span className="block text-base-content/60 text-xs">
                        {invite.role} · {invite.expires_at?.slice(0, 10) ?? "∞"}
                      </span>
                    </span>
                    <span
                      className={`badge badge-sm ${used ? "badge-ghost" : expired ? "badge-error" : "badge-success"}`}
                    >
                      {used
                        ? t("settings.invite_used")
                        : expired
                          ? t("settings.invite_expired")
                          : t("settings.invite_active")}
                    </span>
                    {!used && !expired && (
                      <Tooltip label={t("settings.invite_copy")}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-circle"
                          onClick={() => void copyLink(invite)}
                        >
                          {copied === invite.code ? (
                            <Check className="size-4 text-success" />
                          ) : (
                            <Copy className="size-4" />
                          )}
                        </button>
                      </Tooltip>
                    )}
                    <Tooltip label={t("common.delete")}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-circle text-error"
                        onClick={() => void removeInvite(invite)}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </Tooltip>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.tokens_title")}</h2>
        <p className="text-base-content/60 text-sm">{t("settings.tokens_desc")}</p>

        <form onSubmit={createToken} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("common.name")}</span>
            <input
              className="input"
              value={tokenName}
              onChange={(event) => setTokenName(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn btn-primary">
            <KeyRound className="size-4" />
            {t("common.create")}
          </button>
        </form>

        {freshToken && (
          <div className="rounded-box border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm">{t("settings.token_created_once")}</p>
            <code className="mt-1 block break-all font-mono text-xs">{freshToken}</code>
          </div>
        )}

        {tokensLoading ? (
          <SkeletonRows rows={2} />
        ) : tokens.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("common.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center gap-2 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{token.name}</span>
                  <span className="block text-base-content/60 text-xs">
                    {token.created_at?.slice(0, 10)}
                  </span>
                </span>
                <Tooltip label={t("common.delete")}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-circle text-error"
                    onClick={() => void removeToken(token)}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </Tooltip>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.feed_title")}</h2>
        <p className="text-base-content/60 text-sm">{t("settings.feed_desc")}</p>

        <form onSubmit={createFeed} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("settings.feed_name")}</span>
            <input
              className="input"
              value={feedName}
              onChange={(event) => setFeedName(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn btn-primary">
            <CalendarDays className="size-4" />
            {t("common.create")}
          </button>
        </form>

        {freshFeed && (
          <div className="flex flex-col gap-1 rounded-box border border-warning/40 bg-warning/10 p-3">
            <p className="text-sm">{t("settings.feed_created_once")}</p>
            <span className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all font-mono text-xs">{freshFeed}</code>
              <button type="button" className="btn btn-sm" onClick={() => void copyFeedLink()}>
                <Copy className="size-4" />
                {t("settings.feed_copy")}
              </button>
            </span>
          </div>
        )}

        {feedsLoading ? (
          <SkeletonRows rows={2} />
        ) : feeds.length === 0 ? (
          <p className="text-base-content/60 text-sm">{t("settings.feed_empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
            {feeds.map((feed) => (
              <li key={feed.id} className="flex items-center gap-2 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{feed.name}</span>
                  <span className="block text-base-content/60 text-xs">
                    {feed.revoked_at
                      ? t("settings.feed_revoked")
                      : `${t("settings.feed_last_used")}: ${
                          feed.last_used_at ? formatDate(feed.last_used_at, locale) : "—"
                        }`}
                  </span>
                </span>
                {!feed.revoked_at && (
                  <Tooltip label={t("common.delete")}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-circle text-error"
                      onClick={() => void revokeFeed(feed)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </Tooltip>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />

      {resetUser && (
        <Modal
          title={t("settings.users_reset_password")}
          onClose={() => {
            setResetUser(null);
            setResetPasswordValue("");
          }}
        >
          <form onSubmit={submitResetPassword} className="flex flex-col gap-4">
            <FormField label={t("settings.users_new_password_prompt", { login: resetUser.login })}>
              <input
                className="input w-full"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={resetPasswordValue}
                onChange={(event) => setResetPasswordValue(event.target.value)}
                required
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setResetUser(null);
                  setResetPasswordValue("");
                }}
              >
                {t("common.cancel")}
              </button>
              <button type="submit" className="btn btn-primary" disabled={resetting}>
                {t("common.save")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
