"use client";

/**
 * FinApp web — the profile.
 *
 * The account itself, as in HomeHub's profile page: the form and avatar, the
 * password, two-factor authentication (with one-time backup codes), the
 * linked OIDC account, the active sessions and the notifications (browser
 * push + Shoutrrr). Instance settings (integrations, access, admin, data)
 * live on the settings page.
 */

import { Bell, KeyRound, Send, ShieldCheck } from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { CurrencyPicker } from "@/components/currency-picker";
import { FormField } from "@/components/form-field";
import { NotificationPrefsSection } from "@/components/profile/notification-prefs-section";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { SkeletonRows } from "@/components/skeleton";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { normalizeLocale, useI18n } from "@/i18n/client";
import { LOCALES, localeName } from "@/i18n/client-messages";
import { isValidShoutrrrTarget, splitShoutrrrTargets } from "@/lib/server/notify-types";

interface Session {
  id: number;
  created_at: string;
  expires_at: string;
  is_current: boolean;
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

export default function ProfilePage() {
  const { t, locale, setLocale } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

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
    // Every target in the field must be usable and match the picked provider;
    // a comma inside one target (Telegram chats) does not split it.
    const targets = splitShoutrrrTargets(url).map((target) => normalizeShoutrrrUrl(target));
    if (targets.length === 0 || !targets.every(isValidShoutrrrTarget)) {
      return t("settings.shoutrrr_url_invalid");
    }
    if (!shoutrrrProvider) return t("settings.shoutrrr_provider_required");
    if (shoutrrrProvider === "custom") {
      const http = targets.every(
        (target) => target.startsWith("http://") || target.startsWith("https://"),
      );
      return http ? "" : t("settings.shoutrrr_url_invalid");
    }
    const prefix = shoutrrrProvider;
    const matches = targets.every(
      (target) =>
        target.toLowerCase().startsWith(`${prefix}://`) ||
        target.toLowerCase().startsWith(`${prefix}+`),
    );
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
    // Normalize each target on its own and store one per line (the HomeHub pattern).
    const url = splitShoutrrrTargets(shoutrrrUrl)
      .map((target) => normalizeShoutrrrUrl(target))
      .join("\n");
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
  const [totpBackupCodes, setTotpBackupCodes] = useState<string[]>([]);
  const [backupPassword, setBackupPassword] = useState("");

  async function startTotpSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTotpLoading(true);
    try {
      const data = await api<{ secret: string; qr: string; backup_codes?: string[] }>(
        "/users/2fa/setup",
        {
          method: "POST",
          body: { password: totpPassword },
        },
      );
      setTotpSecret(data.secret);
      setTotpQr(data.qr);
      setTotpBackupCodes(data.backup_codes ?? []);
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

  /** Replaces the backup codes (the old set stops working at once). */
  async function regenerateBackupCodes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTotpLoading(true);
    try {
      const data = await api<{ backup_codes?: string[] }>("/users/2fa/backup-codes", {
        method: "POST",
        body: { password: backupPassword },
      });
      setTotpBackupCodes(data.backup_codes ?? []);
      setBackupPassword("");
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    } finally {
      setTotpLoading(false);
    }
  }

  // ── Linked external account ────────────────────────────────────────────────────────────────
  const [linked, setLinked] = useState<{
    hasPassword: boolean;
    oidcLinked: boolean;
    oidcAccountId: string | null;
    oidcEnabled: boolean;
    providerName: string | null;
  } | null>(null);
  const loadLinked = useCallback(async () => {
    try {
      setLinked(await api("/users/linked-account"));
    } catch {
      setLinked(null);
    }
  }, []);

  useEffect(() => {
    void loadLinked();
  }, [loadLinked]);

  async function unlinkOidc() {
    if (!linked?.oidcAccountId) return;
    if (!(await confirm({ description: t("profile.linked_unlink_confirm") }))) return;
    try {
      await api("/users/linked-account", {
        method: "DELETE",
        body: { account_id: linked.oidcAccountId },
      });
      await loadLinked();
      toast.success(t("common.saved"));
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <h1 className="font-semibold font-serif text-2xl">{t("profile.title")}</h1>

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
              onChange={(event) => setLocale(normalizeLocale(event.target.value))}
            >
              {LOCALES.map((item) => (
                <option key={item} value={item}>
                  {localeName(item)}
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
            {totpBackupCodes.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="font-medium text-sm">{t("settings.totp_backup_title")}</p>
                <p className="text-base-content/60 text-sm">{t("settings.totp_backup_desc")}</p>
                <div className="grid grid-cols-2 gap-1 font-mono text-sm">
                  {totpBackupCodes.map((code) => (
                    <code key={code}>{code}</code>
                  ))}
                </div>
              </div>
            )}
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

        {totpEnabled && (
          <form onSubmit={regenerateBackupCodes} className="flex flex-col gap-2">
            <p className="font-medium text-sm">{t("settings.totp_backup_title")}</p>
            <p className="text-base-content/60 text-sm">{t("settings.totp_backup_desc")}</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="text-base-content/60">{t("settings.password_current")}</span>
                <input
                  className="input w-full max-w-xs"
                  type="password"
                  value={backupPassword}
                  onChange={(event) => setBackupPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>
              <button type="submit" className="btn btn-outline" disabled={totpLoading}>
                <KeyRound className="size-4" />
                {t("settings.totp_backup_regenerate")}
              </button>
            </div>
            {totpBackupCodes.length > 0 && (
              <div className="grid grid-cols-2 gap-1 font-mono text-sm">
                {totpBackupCodes.map((code) => (
                  <code key={code}>{code}</code>
                ))}
              </div>
            )}
          </form>
        )}
      </div>

      {/* Linked external account */}
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("profile.linked_title")}</h2>
        {!linked?.oidcEnabled ? (
          <p className="text-base-content/60 text-sm">{t("profile.linked_oidc_off")}</p>
        ) : linked.oidcLinked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              {t("profile.linked_oidc", { provider: linked.providerName ?? "OIDC" })}
            </p>
            <button
              type="button"
              className="btn btn-ghost btn-sm text-error"
              onClick={() => void unlinkOidc()}
            >
              {t("profile.linked_unlink")}
            </button>
          </div>
        ) : (
          <p className="text-base-content/60 text-sm">{t("profile.linked_none")}</p>
        )}
      </section>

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

      <NotificationPrefsSection />
    </div>
  );
}
