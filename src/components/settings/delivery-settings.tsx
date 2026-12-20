"use client";

/** Shared controls for browser push, VAPID, bell tests and Shoutrrr. */
import { Bell, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { profileMutation, profileRequest } from "@/components/profile/profile-ui";
import { useConfirm } from "@/components/providers/confirm-provider";
import { detectShoutrrrProvider, SHOUTRRR_PROVIDERS } from "@/lib/delivery-providers";

const PATH = "/api/profile/delivery";
type DeliveryState = {
  publicKey: string | null;
  subjectEmail: string | null;
  shoutrrrConfigured: boolean;
  subscribed: boolean;
};

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const padded = key.padEnd(Math.ceil(key.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded.replace(/-/g, "+").replace(/_/g, "/")), (byte) =>
    byte.charCodeAt(0),
  );
}

function usesKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const actual = subscription.options.applicationServerKey;
  if (!actual) return false;
  const bytes = new Uint8Array(actual);
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

export function DeliverySettings() {
  const t = useTranslations("suiteDelivery");
  const confirm = useConfirm();
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const localSubscription = useRef<PushSubscription | null>(null);
  const active = useRef(false);
  const [state, setState] = useState<DeliveryState | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [vapidEmail, setVapidEmail] = useState("");
  const [shoutrrrUrl, setShoutrrrUrl] = useState("");
  const [shoutrrrProvider, setShoutrrrProvider] = useState("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry counter starts a fresh request.
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (window.isSecureContext && "PushManager" in window && "serviceWorker" in navigator) {
        try {
          const worker = await navigator.serviceWorker.register("/sw.js");
          const existing = await worker.pushManager.getSubscription();
          if (controller.signal.aborted) return;
          registration.current = worker;
          localSubscription.current = existing;
          setReady(true);
        } catch {
          if (controller.signal.aborted) return;
          setReady(false);
        }
      }
      const endpoint = localSubscription.current?.endpoint;
      const path = endpoint ? `${PATH}?endpoint=${encodeURIComponent(endpoint)}` : PATH;
      try {
        const result = await profileRequest<DeliveryState>(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setState(result);
        setVapidEmail(result.subjectEmail ?? "");
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  async function run(action: () => Promise<void>, success?: string) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : t("error"));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold font-serif text-lg">{t("pushTitle")}</h2>
        {failed ? (
          <div className="flex items-center justify-between gap-3">
            <p role="alert" className="text-error text-sm">
              {t("error")}
            </p>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setFailed(false);
                retry((value) => value + 1);
              }}
            >
              {t("retry")}
            </button>
          </div>
        ) : (
          <div role="status" aria-label={t("loading")} className="skeleton h-32 w-full" />
        )}
      </section>
    );
  }

  const vapidKey = state.publicKey;
  const vapidSubjectEmail = state.subjectEmail;
  const subscription = state.subscribed && localSubscription.current;
  const supportUnavailable = !ready;
  const shoutrrrTrimmed = shoutrrrUrl.trim();
  const selectedShoutrrr = SHOUTRRR_PROVIDERS.find((provider) => provider.key === shoutrrrProvider);
  const shoutrrrPlaceholder = selectedShoutrrr?.placeholder ?? SHOUTRRR_PROVIDERS[0]?.placeholder;

  function enablePush() {
    const worker = registration.current;
    if (!worker || !vapidKey) return;
    return run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        throw new Error(t("pushNotGranted"));
      }
      const service = worker.active ? worker : await navigator.serviceWorker.ready;
      const bytes = keyBytes(vapidKey);
      let existing = await service.pushManager.getSubscription();
      if (existing && !usesKey(existing, bytes)) {
        await existing.unsubscribe();
        existing = null;
        localSubscription.current = null;
      }
      const created =
        existing ??
        (await service.pushManager.subscribe({
          applicationServerKey: bytes,
          userVisibleOnly: true,
        }));
      try {
        await profileMutation(PATH, "POST", {
          action: "subscribe",
          subscription: created.toJSON(),
          publicKey: vapidKey,
        });
      } catch (reason) {
        if (!existing) await created.unsubscribe().catch(() => undefined);
        throw reason;
      }
      localSubscription.current = created;
      setState((current) => current && { ...current, subscribed: true });
    }, t("pushEnabled"));
  }

  async function detachSubscription() {
    const previous = localSubscription.current;
    localSubscription.current = null;
    if (previous) await previous.unsubscribe().catch(() => undefined);
  }

  function disablePush() {
    if (!subscription) return;
    return run(async () => {
      await profileMutation(PATH, "POST", {
        action: "unsubscribe",
        endpoint: subscription.endpoint,
      });
      await detachSubscription();
      setState((current) => current && { ...current, subscribed: false });
    }, t("pushDisabled"));
  }

  async function generateVapid() {
    const email = vapidEmail.trim();
    if (
      !email ||
      !(await confirm({
        description: t(vapidKey ? "vapidGenerateConfirm" : "vapidGenerateFirstConfirm"),
        danger: Boolean(vapidKey),
      }))
    )
      return;
    await run(async () => {
      const result = await profileMutation<{ publicKey: string }>(PATH, "POST", {
        action: "generate",
        email,
      });
      if (subscription) await detachSubscription();
      setState(
        (current) =>
          current && {
            ...current,
            subscribed: false,
            publicKey: result.publicKey,
            subjectEmail: email,
          },
      );
    }, t("vapidGeneratedSuccess"));
  }

  async function deleteVapid() {
    if (!(await confirm({ description: t("vapidDeleteConfirm"), danger: true }))) return;
    await run(async () => {
      await profileMutation(PATH, "POST", { action: "delete-vapid" });
      if (subscription) await detachSubscription();
      setState(
        (current) =>
          current && { ...current, subscribed: false, publicKey: null, subjectEmail: null },
      );
    }, t("vapidDeletedSuccess"));
  }

  function sendTestPush() {
    return run(async () => {
      const result = await profileMutation<{ sent: number; failed: number }>(PATH, "POST", {
        action: "test-push",
      });
      setMessage(t("testPushResult", result));
    });
  }

  function sendTestBell() {
    return run(async () => {
      await profileMutation(PATH, "POST", { action: "test-bell" });
    }, t("testBellSent"));
  }

  function onShoutrrrChange(value: string) {
    setShoutrrrUrl(value);
    const suggested = detectShoutrrrProvider(value);
    if (suggested) setShoutrrrProvider(suggested);
  }

  function saveShoutrrr() {
    return run(async () => {
      await profileMutation(PATH, "POST", { action: "save-shoutrrr", url: shoutrrrTrimmed });
      setShoutrrrUrl("");
      setState((current) => current && { ...current, shoutrrrConfigured: true });
    }, t("saved"));
  }

  async function disableShoutrrr() {
    if (!(await confirm({ description: t("shoutrrrDisableConfirm"), danger: true }))) return;
    await run(async () => {
      await profileMutation(PATH, "POST", { action: "save-shoutrrr", url: null });
      setShoutrrrUrl("");
      setShoutrrrProvider("");
      setState((current) => current && { ...current, shoutrrrConfigured: false });
    }, t("shoutrrrDisabledMsg"));
  }

  function sendTestShoutrrr() {
    return run(async () => {
      await profileMutation(PATH, "POST", { action: "test-shoutrrr" });
    }, t("shoutrrrTestSent"));
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-semibold font-serif text-lg">{t("pushTitle")}</h2>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm">{t("pushCardTitle")}</p>
          <p className="text-base-content/60 text-xs">{t("pushCardDesc")}</p>
        </div>
        {supportUnavailable ? (
          <span className="text-base-content/60 text-sm">{t("pushUnsupported")}</span>
        ) : subscription ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void sendTestPush()}
            >
              <Send className="size-4" />
              {t("pushTest")}
            </button>
            <button
              type="button"
              className="btn btn-error btn-sm"
              disabled={busy}
              onClick={() => void disablePush()}
            >
              {t("pushDisable")}
            </button>
          </div>
        ) : !vapidKey ? (
          <span className="text-warning text-sm">{t("pushNotConfigured")}</span>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => void enablePush()}
          >
            {t("pushEnable")}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
        <div>
          <p className="text-sm">{t("vapidTitle")}</p>
          <p className="text-base-content/60 text-xs">{t("vapidDesc")}</p>
        </div>
        <p className={vapidKey ? "text-success text-sm" : "text-warning text-sm"}>
          {vapidKey
            ? t("vapidConfiguredFor", { email: vapidSubjectEmail || "-" })
            : t("vapidNotConfigured")}
        </p>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-base-content/60">{t("vapidEmail")}</span>
          <input
            className="input w-full max-w-sm"
            type="email"
            value={vapidEmail}
            onChange={(event) => setVapidEmail(event.target.value)}
            placeholder="name@example.com"
          />
        </label>
        <p className="text-base-content/60 text-xs">{t("vapidEmailHint")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || !vapidEmail.trim()}
            onClick={() => void generateVapid()}
          >
            {vapidKey ? t("vapidRegenerate") : t("vapidGenerate")}
          </button>
          {vapidKey && (
            <button
              type="button"
              className="btn btn-error btn-sm"
              disabled={busy}
              onClick={() => void deleteVapid()}
            >
              {t("vapidDelete")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => void sendTestBell()}
          >
            <Bell className="size-4" />
            {t("bellTest")}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
        <div>
          <p className="text-sm">{t("shoutrrrCardTitle")}</p>
          <p className="text-base-content/60 text-xs">{t("shoutrrrDesc")}</p>
        </div>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-base-content/60">{t("shoutrrrProvider")}</span>
          <select
            className="select w-full max-w-sm"
            value={shoutrrrProvider}
            disabled={busy}
            onChange={(event) => setShoutrrrProvider(event.target.value)}
          >
            <option value="">{t("shoutrrrProviderPlaceholder")}</option>
            {SHOUTRRR_PROVIDERS.map((provider) => (
              <option key={provider.key} value={provider.key}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-base-content/60">{t("shoutrrr")}</span>
          <input
            className="input w-full max-w-xl font-mono text-xs"
            value={shoutrrrUrl}
            onChange={(event) => onShoutrrrChange(event.target.value)}
            placeholder={shoutrrrPlaceholder}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
          />
        </label>
        {state.shoutrrrConfigured && <p className="text-success text-sm">{t("configured")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {(!state.shoutrrrConfigured || shoutrrrTrimmed) && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy || !shoutrrrTrimmed || !shoutrrrProvider}
              onClick={() => void saveShoutrrr()}
            >
              {t("shoutrrrSave")}
            </button>
          )}
          {state.shoutrrrConfigured && (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy || Boolean(shoutrrrTrimmed)}
                onClick={() => void sendTestShoutrrr()}
              >
                {t("shoutrrrTest")}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => void disableShoutrrr()}
              >
                {t("shoutrrrDisable")}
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
              {t("shoutrrrDocs")}
            </a>
          )}
        </div>
      </div>

      {message && (
        <p role="status" className="text-success text-sm">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
    </section>
  );
}
