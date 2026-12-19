"use client";

/** FinApp notification transport and delivery settings. */
import { Bell, Send } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { NotificationPrefsSection } from "@/components/profile/notification-prefs-section";
import { useConfirm } from "@/components/providers/confirm-provider";
import { useToast } from "@/components/providers/toast-provider";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/api";
import { useAuth } from "@/components/providers/auth-provider";
import { isValidShoutrrrTarget, splitShoutrrrTargets } from "@/lib/server/notify-types";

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

export function FinAppDeliverySettings() {
  const { t } = useI18n();
  const { user, reload } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();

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

  return (
    <>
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
    </>
  );
}
