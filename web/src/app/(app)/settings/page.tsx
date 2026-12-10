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
  Bell,
  CalendarDays,
  Check,
  Copy,
  Download,
  KeyRound,
  Send,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { CurrencyPicker } from "@/components/currency-picker";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ImportCsvModal } from "@/components/settings/import-csv-modal";
import { SkeletonRows } from "@/components/skeleton";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { LOCALES, useI18n } from "@/lib/i18n";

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

const NAMES: Record<string, string> = { ru: "Русский", en: "English" };

/** Today as the API and the date inputs want it: the local day, not UTC. */
function todayValue(): string {
  return new Date().toLocaleDateString("sv-SE");
}

/**
 * The avatar as a data URL, scaled to fit `size` on its longest side.
 *
 * The API accepts a data URL and caps its length, so a phone photo has to come down first. The
 * image is drawn on a canvas and re-encoded as PNG, which also drops the metadata.
 */
async function resizeImage(file: File, size: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

/** The colour of the two-factor marker in the administrator's user list. */
function twoFactorTone(enabled: boolean): string {
  return enabled ? "text-success text-xs" : "text-base-content/50 text-xs";
}

interface ShoutrrrProvider {
  key: string;
  label: string;
  placeholder: string;
  docsUrl: string;
}

// The providers the Shoutrrr URL field knows about: the label names the service, the placeholder
// shows the URL shape, and the docs link opens that service's page in the Shoutrrr documentation.
const SHOUTRRR_PROVIDERS: ShoutrrrProvider[] = [
  {
    key: "telegram",
    label: "Telegram",
    placeholder: "telegram://bot-token@telegram?chats=@channel-1,chat-id-1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/telegram/",
  },
  {
    key: "discord",
    label: "Discord",
    placeholder: "discord://token@id",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/discord/",
  },
  {
    key: "gotify",
    label: "Gotify",
    placeholder: "gotify://gotify-host/token",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/gotify/",
  },
  {
    key: "slack",
    label: "Slack",
    placeholder: "slack://token-a/token-b/token-c",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/slack/",
  },
  {
    key: "matrix",
    label: "Matrix",
    placeholder: "matrix://username:password@host:port/?rooms=!roomID1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/matrix/",
  },
  {
    key: "ntfy",
    label: "Ntfy",
    placeholder: "ntfy://username:password@ntfy.sh/topic",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/ntfy/",
  },
  {
    key: "pushover",
    label: "Pushover",
    placeholder: "pushover://shoutrrr:apiToken@userKey/?devices=device1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/pushover/",
  },
  {
    key: "pushbullet",
    label: "Pushbullet",
    placeholder: "pushbullet://api-token/device/#channel/email",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/pushbullet/",
  },
  {
    key: "bark",
    label: "Bark",
    placeholder: "bark://devicekey@host",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/bark/",
  },
  {
    key: "email",
    label: "Email (SMTP)",
    placeholder: "smtp://username:password@host:port/?from=fromAddress&to=recipient1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/email/smtp/",
  },
  {
    key: "googlechat",
    label: "Google Chat",
    placeholder: "googlechat://chat.googleapis.com/v1/spaces/FOO/messages?key=bar&token=baz",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/googlechat/",
  },
  {
    key: "mattermost",
    label: "Mattermost",
    placeholder: "mattermost://username@mattermost-host/token/channel",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/mattermost/",
  },
  {
    key: "rocketchat",
    label: "Rocket.Chat",
    placeholder: "rocketchat://username@rocketchat-host/token/channel",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/rocketchat/",
  },
  {
    key: "teams",
    label: "Microsoft Teams",
    placeholder: "teams://group@tenant/altId/groupOwner?host=organization.webhook.office.com",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/teams/",
  },
  {
    key: "zulip",
    label: "Zulip",
    placeholder: "zulip://bot-mail:bot-key@zulip-domain/?stream=name-or-id&topic=name",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/chat/zulip/",
  },
  {
    key: "ifttt",
    label: "IFTTT",
    placeholder: "ifttt://key/?events=event1&value1=value1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/ifttt/",
  },
  {
    key: "join",
    label: "Join",
    placeholder: "join://shoutrrr:api-key@join/?devices=device1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/push/join/",
  },
  {
    key: "opsgenie",
    label: "OpsGenie",
    placeholder: "opsgenie://host/token?responders=responder1",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/incident/opsgenie/",
  },
  {
    key: "generic",
    label: "Generic Webhook",
    placeholder: "generic://example.com?template=json",
    docsUrl: "https://shoutrrr.nickfedor.com/latest/services/specialized/generic/",
  },
  {
    key: "custom",
    label: "Custom HTTP(S)",
    placeholder: "https://example.com/webhook",
    docsUrl: "",
  },
];

/** The provider a stored URL belongs to (a plain http(s) URL is "custom"), or "" when unknown. */
function detectShoutrrrProvider(url: string): string {
  if (!url) return "";
  const lower = url.toLowerCase();
  for (const provider of SHOUTRRR_PROVIDERS) {
    if (provider.key === "custom") {
      if (lower.startsWith("http://") || lower.startsWith("https://")) return provider.key;
      continue;
    }
    if (lower.startsWith(`${provider.key}://`) || lower.startsWith(`${provider.key}+`)) {
      return provider.key;
    }
  }
  return "";
}

/** Drops an accidental http(s) scheme inside a Shoutrrr URL (gotify://https://host/token). */
function normalizeShoutrrrUrl(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*):\/\/(https?:\/\/)/i, "$1://");
}

/** The VAPID public key arrives base64url; PushManager wants the raw bytes. */
function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const decoded = window.atob(normalized);
  const bytes = new Uint8Array(new ArrayBuffer(decoded.length));
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

export default function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

  const admin = user?.role === "admin";

  // ── Profile ────────────────────────────────────────────────────────────────────────────────
  const [currency, setCurrency] = useState(user?.base_currency ?? "USD");
  const [savingProfile, setSavingProfile] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarStamp, setAvatarStamp] = useState(0);
  const avatarInput = useRef<HTMLInputElement>(null);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    try {
      await api("/users/settings", {
        method: "PATCH",
        body: { language: locale, base_currency: currency.toUpperCase() },
      });
      await reload();
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSavingProfile(false);
    }
  }

  /** The avatar is a data URL; the API caps it, so the file is drawn down to 256px first. */
  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) {
      toast.error(t("settings.avatar_invalid"));
      return;
    }
    setAvatarBusy(true);
    try {
      const dataUrl = await resizeImage(file, 256);
      await api("/users/settings", { method: "PATCH", body: { avatar: dataUrl } });
      await reload();
      setAvatarStamp(Date.now());
      toast.success(t("common.saved"));
    } catch {
      toast.error(t("settings.avatar_invalid"));
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true);
    try {
      await api("/users/settings", { method: "PATCH", body: { avatar: null } });
      await reload();
      setAvatarStamp(Date.now());
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setAvatarBusy(false);
    }
  }

  // ── Password ───────────────────────────────────────────────────────────────────────────────
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingPassword(true);
    try {
      await api("/users/change-password", {
        method: "POST",
        body: { current_password: currentPassword, new_password: newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setSavingPassword(false);
    }
  }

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

  // ── Notifications: the browser push, its VAPID keys and the Shoutrrr URL ───────────────────
  const [pushSupported, setPushSupported] = useState<boolean | null>(null);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [pushLoading, setPushLoading] = useState(false);
  const [testLoading, setTestLoading] = useState(false);
  const [vapidEmail, setVapidEmail] = useState("");
  const [vapidSaving, setVapidSaving] = useState(false);
  const [shoutrrrUrl, setShoutrrrUrl] = useState("");
  const [shoutrrrProvider, setShoutrrrProvider] = useState("");
  const [shoutrrrSaving, setShoutrrrSaving] = useState(false);
  const [shoutrrrTesting, setShoutrrrTesting] = useState(false);

  const vapidConfigured = Boolean(user?.vapid_public_key);
  const vapidSubjectEmail = String(user?.vapid_subject ?? "").replace(/^mailto:/i, "");
  const shoutrrrSet = Boolean(user?.shoutrrr_url_set);
  const shoutrrrDirty = shoutrrrUrl.trim() !== String(user?.shoutrrr_url ?? "");
  const selectedShoutrrr = SHOUTRRR_PROVIDERS.find((item) => item.key === shoutrrrProvider);
  const shoutrrrPlaceholder = selectedShoutrrr?.placeholder ?? SHOUTRRR_PROVIDERS[0].placeholder;

  /**
   * The URL must match the provider picked above, or be a plain http(s) webhook. A stored value
   * comes back masked and cannot be re-validated, so the check runs only while it is being edited.
   */
  function shoutrrrUrlProblem(url: string, editing: boolean): string {
    if (!editing || !url) return "";
    const normalized = normalizeShoutrrrUrl(url).toLowerCase();
    if (!shoutrrrProvider) return t("settings.shoutrrr_provider_required");
    if (shoutrrrProvider === "custom") {
      const http = normalized.startsWith("http://") || normalized.startsWith("https://");
      return http ? "" : t("settings.shoutrrr_url_invalid");
    }
    const prefix = shoutrrrProvider;
    const matches = normalized.startsWith(`${prefix}://`) || normalized.startsWith(`${prefix}+`);
    return matches
      ? ""
      : t("settings.shoutrrr_url_invalid_provider", {
          provider: selectedShoutrrr?.label ?? shoutrrrProvider,
        });
  }

  const shoutrrrError = shoutrrrUrlProblem(shoutrrrUrl.trim(), shoutrrrDirty);
  const shoutrrrCanSave = Boolean(shoutrrrUrl.trim()) && !shoutrrrError;
  const vapidActionLabel = vapidConfigured
    ? t("settings.vapid_regenerate")
    : t("settings.vapid_generate");
  const vapidStatus = vapidConfigured
    ? t("settings.vapid_configured_for", { email: vapidSubjectEmail || "-" })
    : t("settings.vapid_not_configured");

  // The service worker is registered once, because `pushManager` needs it; the VAPID public key
  // says whether the administrator has generated the keys yet.
  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      window.isSecureContext;
    setPushSupported(supported);
    if (!supported) return;
    let active = true;
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        const existing = await registration.pushManager.getSubscription();
        if (active) setSubscription(existing);
      } catch {
        // Without a service worker the switch simply stays off.
      }
      try {
        const data = await api<{ publicKey: string | null }>("/vapid-public-key");
        if (active) setVapidKey(data.publicKey);
      } catch {
        if (active) setVapidKey(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // The secrets start from the masked preview the API sends (it never returns them in full).
  useEffect(() => {
    setVapidEmail(String(user?.vapid_subject ?? "").replace(/^mailto:/i, ""));
    setShoutrrrUrl(String(user?.shoutrrr_url ?? ""));
    setShoutrrrProvider(detectShoutrrrProvider(String(user?.shoutrrr_url ?? "")));
  }, [user]);

  async function enablePush() {
    if (!pushSupported) {
      toast.error(t("notifications.push_require_https"));
      return;
    }
    if (!vapidKey) {
      toast.error(t("notifications.push_not_configured_msg"));
      return;
    }
    if (Notification.permission === "denied") {
      toast.error(t("notifications.push_denied"));
      return;
    }
    if (Notification.permission !== "granted") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error(t("notifications.push_not_granted"));
        return;
      }
    }
    setPushLoading(true);
    try {
      // Register here as well: if the worker is missing, `register` rejects (a visible error)
      // instead of leaving `ready` pending forever.
      const registration = await navigator.serviceWorker.register("/sw.js");
      const ready = registration.active ? registration : await navigator.serviceWorker.ready;
      const created = await ready.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      await api("/subscribe", { method: "POST", body: { subscription: created.toJSON() } });
      setSubscription(created);
      toast.success(t("notifications.push_enabled"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("notifications.push_enable_failed"));
    } finally {
      setPushLoading(false);
    }
  }

  async function disablePush() {
    if (!subscription) return;
    setPushLoading(true);
    try {
      // Tell the server first: a browser-only unsubscribe would leave a dead endpoint behind.
      await api("/unsubscribe", { method: "POST", body: { endpoint: subscription.endpoint } });
      await subscription.unsubscribe().catch(() => {});
      setSubscription(null);
      toast.success(t("notifications.push_disabled"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("notifications.push_disable_failed"));
    } finally {
      setPushLoading(false);
    }
  }

  async function sendTestPush() {
    setTestLoading(true);
    try {
      const result = await api<{ sent: number; failed: number }>("/send-test", {
        method: "POST",
        body: {},
      });
      toast.success(`${t("notifications.test_push_sent")}: ${result.sent} / ${result.failed}`);
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("notifications.test_push_failed"));
    } finally {
      setTestLoading(false);
    }
  }

  async function sendTestBell() {
    setTestLoading(true);
    try {
      await api("/send-test-bell", { method: "POST", body: {} });
      toast.success(t("notifications.test_bell_sent"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("notifications.test_bell_failed"));
    } finally {
      setTestLoading(false);
    }
  }

  async function generateVapid() {
    const email = vapidEmail.trim();
    if (!email) return;
    const confirmed = await confirm({
      title: vapidActionLabel,
      description: t("settings.vapid_generate_confirm"),
      confirmLabel: vapidActionLabel,
    });
    if (!confirmed) return;
    setVapidSaving(true);
    try {
      const result = await api<{ publicKey: string }>("/vapid/generate", {
        method: "POST",
        body: { subject: email },
      });
      setVapidKey(result.publicKey);
      // The server dropped every subscription: this browser's one is tied to the old keys.
      if (subscription) {
        await subscription.unsubscribe().catch(() => {});
        setSubscription(null);
      }
      await reload();
      toast.success(t("settings.vapid_generated_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setVapidSaving(false);
    }
  }

  async function deleteVapid() {
    const confirmed = await confirm({
      title: t("settings.vapid_delete"),
      description: t("settings.vapid_delete_confirm"),
      confirmLabel: t("settings.vapid_delete"),
      danger: true,
    });
    if (!confirmed) return;
    setVapidSaving(true);
    try {
      await api("/vapid/delete", { method: "POST" });
      setVapidKey(null);
      if (subscription) {
        await subscription.unsubscribe().catch(() => {});
        setSubscription(null);
      }
      await reload();
      toast.success(t("settings.vapid_deleted_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setVapidSaving(false);
    }
  }

  async function saveShoutrrr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = normalizeShoutrrrUrl(shoutrrrUrl.trim());
    setShoutrrrUrl(url);
    if (!url || shoutrrrError) return;
    setShoutrrrSaving(true);
    try {
      await api("/users/settings", { method: "PATCH", body: { shoutrrr_url: url } });
      await reload();
      toast.success(t("settings.shoutrrr_saved_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setShoutrrrSaving(false);
    }
  }

  async function disableShoutrrr() {
    const confirmed = await confirm({
      title: t("settings.shoutrrr_disable"),
      description: t("settings.shoutrrr_disable_confirm"),
      confirmLabel: t("settings.shoutrrr_disable"),
      danger: true,
    });
    if (!confirmed) return;
    setShoutrrrSaving(true);
    try {
      await api("/users/settings", { method: "PATCH", body: { shoutrrr_url: null } });
      setShoutrrrUrl("");
      setShoutrrrProvider("");
      await reload();
      toast.success(t("settings.shoutrrr_disabled_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setShoutrrrSaving(false);
    }
  }

  async function sendTestShoutrrr() {
    setShoutrrrTesting(true);
    try {
      await api("/send-test-shoutrrr", { method: "POST", body: {} });
      toast.success(t("notifications.test_shoutrrr_sent"));
    } catch (err) {
      toast.error(
        (err as { message?: string })?.message ?? t("notifications.test_shoutrrr_failed"),
      );
    } finally {
      setShoutrrrTesting(false);
    }
  }

  /** The push switch: unsupported, subscribed, ready to enable, or waiting for VAPID keys. */
  function renderPushAction() {
    if (!pushSupported) {
      return <span className="text-base-content/60 text-sm">{t("settings.push_unsupported")}</span>;
    }
    if (subscription) {
      return (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={testLoading}
            onClick={() => void sendTestPush()}
          >
            <Send className="size-4" />
            {testLoading ? t("common.loading") : t("settings.push_test")}
          </button>
          <button
            type="button"
            className="btn btn-error btn-sm"
            disabled={pushLoading}
            onClick={() => void disablePush()}
          >
            {pushLoading ? t("common.loading") : t("settings.push_unsubscribe")}
          </button>
        </div>
      );
    }
    if (!vapidKey) {
      return <span className="text-warning text-sm">{t("settings.push_not_configured")}</span>;
    }
    return (
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={pushLoading}
        onClick={() => void enablePush()}
      >
        {pushLoading ? t("common.loading") : t("settings.push_subscribe")}
      </button>
    );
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

  // ── Access & API: the active sessions ──────────────────────────────────────────────────────
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);

  const loadSessions = useCallback(async () => {
    try {
      const data = await api<{ sessions: Session[] }>("/users/sessions");
      setSessions(data.sessions ?? []);
    } catch {
      setSessions([]);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function terminateSession(session: Session) {
    try {
      await api(`/users/sessions/${session.id}`, { method: "DELETE" });
      await loadSessions();
      toast.success(t("settings.sessions_terminated"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  async function terminateOtherSessions() {
    try {
      await api("/users/logout-all", { method: "POST" });
      await loadSessions();
      toast.success(t("settings.sessions_terminated"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  // ── Access & API: two-factor authentication ────────────────────────────────────────────────
  const totpEnabled = Boolean(user?.totp_enabled);
  const [totpStage, setTotpStage] = useState<"idle" | "confirm">("idle");
  const [totpPassword, setTotpPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpQr, setTotpQr] = useState("");
  const [totpLoading, setTotpLoading] = useState(false);

  async function startTotpSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTotpLoading(true);
    try {
      const data = await api<{ secret: string; qr: string }>("/users/2fa/setup", {
        method: "POST",
        body: { password: totpPassword },
      });
      setTotpSecret(data.secret);
      setTotpQr(data.qr);
      setTotpStage("confirm");
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setTotpLoading(false);
      setTotpPassword("");
    }
  }

  async function enableTotp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTotpLoading(true);
    try {
      await api("/users/2fa/enable", { method: "POST", body: { code: totpCode } });
      await reload();
      setTotpStage("idle");
      setTotpCode("");
      toast.success(t("settings.totp_enabled_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setTotpLoading(false);
    }
  }

  async function disableTotp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTotpLoading(true);
    try {
      await api("/users/2fa/disable", {
        method: "POST",
        body: { password: totpPassword, code: totpCode },
      });
      await reload();
      setTotpPassword("");
      setTotpCode("");
      toast.success(t("settings.totp_disabled_success"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setTotpLoading(false);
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
        <h2 className="font-semibold font-serif text-lg">{t("settings.profile_title")}</h2>
        <form onSubmit={saveProfile} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("auth.username")}</span>
            <input className="input w-full max-w-xs" value={user?.login ?? ""} disabled />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("settings.language")}</span>
            <select
              className="select w-full max-w-xs"
              value={locale}
              onChange={(event) => setLocale(event.target.value === "en" ? "en" : "ru")}
            >
              {LOCALES.map((item) => (
                <option key={item} value={item}>
                  {NAMES[item]}
                </option>
              ))}
            </select>
          </label>
          <FormField label={t("settings.base_currency")}>
            <CurrencyPicker value={currency} onChange={setCurrency} />
            <span className="text-base-content/50 text-xs">{t("settings.base_currency_desc")}</span>
          </FormField>
          <button type="submit" className="btn btn-primary self-start" disabled={savingProfile}>
            {t("common.save")}
          </button>
        </form>

        {/* The picture is saved on its own: it is a file, not a field of the form above. */}
        <div className="flex items-center gap-4 border-base-300 border-t pt-4">
          <Avatar
            login={user?.login ?? ""}
            hasAvatar={Boolean(user?.avatar_set)}
            stamp={avatarStamp}
            className="size-16 text-xl"
          />
          <div className="flex min-w-0 flex-col gap-2">
            <span className="font-medium text-sm">{t("settings.avatar")}</span>
            <span className="text-base-content/60 text-xs">{t("settings.avatar_desc")}</span>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-sm"
                disabled={avatarBusy}
                onClick={() => avatarInput.current?.click()}
              >
                {avatarBusy ? t("common.loading") : t("settings.avatar_upload")}
              </button>
              {Boolean(user?.avatar_set) && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={avatarBusy}
                  onClick={() => void removeAvatar()}
                >
                  {t("settings.avatar_remove")}
                </button>
              )}
            </div>
          </div>
          <input
            ref={avatarInput}
            type="file"
            accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
            aria-label={t("settings.avatar")}
            className="hidden"
            onChange={(event) => void uploadAvatar(event)}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.security_title")}</h2>
        <form onSubmit={changePassword} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("settings.password_current")}</span>
            <input
              className="input w-full max-w-xs"
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-base-content/60">{t("settings.password_new")}</span>
            <input
              className="input w-full max-w-xs"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </label>
          <button type="submit" className="btn btn-primary self-start" disabled={savingPassword}>
            {t("settings.password_change")}
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("settings.notifications_title")}</h2>

        {pushSupported !== null && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm">{t("settings.push_notifications")}</p>
              <p className="text-base-content/60 text-xs">{t("settings.push_desc")}</p>
            </div>
            {renderPushAction()}
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
          <div>
            <p className="text-sm">{t("settings.vapid_title")}</p>
            <p className="text-base-content/60 text-xs">{t("settings.vapid_desc")}</p>
          </div>
          <p className={vapidConfigured ? "text-success text-sm" : "text-warning text-sm"}>
            {vapidStatus}
          </p>
          <FormField label={t("settings.vapid_email")}>
            <input
              className="input w-full max-w-sm"
              type="email"
              value={vapidEmail}
              placeholder={t("settings.vapid_email")}
              disabled={vapidSaving}
              onChange={(event) => setVapidEmail(event.target.value)}
            />
          </FormField>
          <p className="text-base-content/60 text-xs">{t("settings.vapid_email_desc")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={vapidSaving || !vapidEmail.trim()}
              onClick={() => void generateVapid()}
            >
              {vapidSaving ? t("common.loading") : vapidActionLabel}
            </button>
            {vapidConfigured && (
              <button
                type="button"
                className="btn btn-error btn-sm"
                disabled={vapidSaving}
                onClick={() => void deleteVapid()}
              >
                {t("settings.vapid_delete")}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={testLoading}
              onClick={() => void sendTestBell()}
            >
              <Bell className="size-4" />
              {t("settings.bell_test")}
            </button>
          </div>
        </div>

        <form
          onSubmit={saveShoutrrr}
          className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3"
        >
          <div>
            <p className="text-sm">{t("settings.shoutrrr_title")}</p>
            <p className="text-base-content/60 text-xs">{t("settings.shoutrrr_desc")}</p>
          </div>
          <FormField label={t("settings.shoutrrr_provider")}>
            <select
              className="select w-full max-w-sm"
              value={shoutrrrProvider}
              disabled={shoutrrrSaving}
              onChange={(event) => setShoutrrrProvider(event.target.value)}
            >
              <option value="">{t("settings.shoutrrr_provider_placeholder")}</option>
              {SHOUTRRR_PROVIDERS.map((provider) => (
                <option key={provider.key} value={provider.key}>
                  {provider.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label={t("settings.shoutrrr_url")}>
            <input
              className="input w-full max-w-sm"
              value={shoutrrrUrl}
              placeholder={shoutrrrPlaceholder}
              disabled={shoutrrrSaving || shoutrrrTesting}
              onChange={(event) => setShoutrrrUrl(event.target.value)}
            />
          </FormField>
          {shoutrrrError && <p className="text-error text-sm">{shoutrrrError}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {!shoutrrrSet || shoutrrrDirty ? (
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!shoutrrrCanSave || shoutrrrSaving || shoutrrrTesting}
              >
                {shoutrrrSaving ? t("common.loading") : t("settings.shoutrrr_save")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={shoutrrrSaving || shoutrrrTesting}
                  onClick={() => void sendTestShoutrrr()}
                >
                  {shoutrrrTesting ? t("common.loading") : t("settings.shoutrrr_test")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={shoutrrrSaving || shoutrrrTesting}
                  onClick={() => void disableShoutrrr()}
                >
                  {t("settings.shoutrrr_disable")}
                </button>
              </>
            )}
            {selectedShoutrrr?.docsUrl && (
              <a
                className="link text-sm"
                href={selectedShoutrrr.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("settings.shoutrrr_docs")}
              </a>
            )}
          </div>
        </form>
      </section>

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

        {/* Two-factor authentication */}
        <div className="flex flex-col gap-2">
          <p className="font-medium text-sm">{t("settings.totp_title")}</p>
          <p className="text-base-content/60 text-sm">{t("settings.totp_desc")}</p>
          <p className={totpEnabled ? "text-success text-sm" : "text-base-content/60 text-sm"}>
            {totpEnabled ? t("settings.totp_enabled") : t("settings.totp_disabled")}
          </p>

          {!totpEnabled && totpStage === "idle" && (
            <form onSubmit={startTotpSetup} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("settings.password_current")}</span>
                <input
                  className="input w-full max-w-xs"
                  type="password"
                  value={totpPassword}
                  onChange={(event) => setTotpPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={totpLoading}>
                <ShieldCheck className="size-4" />
                {t("settings.totp_setup")}
              </button>
            </form>
          )}

          {!totpEnabled && totpStage === "confirm" && (
            <form onSubmit={enableTotp} className="flex flex-col gap-2">
              {/* biome-ignore lint/performance/noImgElement: a data URI the API itself returned */}
              <img
                src={totpQr}
                alt={t("settings.totp_qr_alt")}
                className="size-44 rounded-box bg-white p-2"
              />
              <code className="break-all font-mono text-xs">{totpSecret}</code>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-base-content/60">{t("auth.totp_code")}</span>
                  <input
                    className="input w-32 tracking-widest"
                    inputMode="numeric"
                    maxLength={8}
                    value={totpCode}
                    onChange={(event) => setTotpCode(event.target.value)}
                    required
                  />
                </label>
                <button type="submit" className="btn btn-primary" disabled={totpLoading}>
                  {t("settings.totp_enable")}
                </button>
              </div>
            </form>
          )}

          {totpEnabled && (
            <form onSubmit={disableTotp} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("settings.password_current")}</span>
                <input
                  className="input w-full max-w-xs"
                  type="password"
                  value={totpPassword}
                  onChange={(event) => setTotpPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("auth.totp_code")}</span>
                <input
                  className="input w-32 tracking-widest"
                  inputMode="numeric"
                  maxLength={8}
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                  required
                />
              </label>
              <button type="submit" className="btn btn-error" disabled={totpLoading}>
                {t("settings.totp_disable")}
              </button>
            </form>
          )}
        </div>

        {/* Active sessions */}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium text-sm">{t("settings.sessions_title")}</p>
              <p className="text-base-content/60 text-sm">{t("settings.sessions_desc")}</p>
            </div>
            {sessions.length > 1 && (
              <button
                type="button"
                className="btn btn-error btn-sm"
                onClick={() => void terminateOtherSessions()}
              >
                {t("settings.sessions_terminate_all")}
              </button>
            )}
          </div>

          {sessionsLoading ? (
            <SkeletonRows rows={2} />
          ) : sessions.length === 0 ? (
            <p className="text-base-content/60 text-sm">{t("settings.sessions_empty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-base-300 rounded-box border border-base-300 bg-base-100">
              {sessions.map((session) => (
                <li key={session.id} className="flex items-center gap-2 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm">{formatDate(session.created_at, locale)}</span>
                      {session.is_current && (
                        <span className="badge badge-primary badge-sm">
                          {t("settings.sessions_current")}
                        </span>
                      )}
                    </span>
                    <span className="block text-base-content/60 text-xs">
                      {t("settings.sessions_expires")}: {formatDate(session.expires_at, locale)}
                    </span>
                  </span>
                  {!session.is_current && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void terminateSession(session)}
                    >
                      {t("settings.sessions_terminate")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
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

      <ImportCsvModal open={importOpen} onClose={() => setImportOpen(false)} />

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
