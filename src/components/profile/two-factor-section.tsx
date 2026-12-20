"use client";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { copyText } from "@/lib/clipboard";
import { ProfileFeedback, ProfileSection, useProfileTask } from "./profile-ui";
export function TwoFactorSection({
  enabled,
  hasPassword,
  onChange,
}: {
  enabled: boolean;
  hasPassword: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const t = useTranslations("suiteProfile");
  const task = useProfileTask();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [uri, setUri] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const secret = uri ? new URL(uri).searchParams.get("secret") : null;
  const passwordField = hasPassword && (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-medium">{t("currentPassword")}</span>
      <input
        type="password"
        autoComplete="current-password"
        className="input w-full sm:max-w-xs"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={task.pending}
      />
    </label>
  );
  function enable(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      const result = await authClient.twoFactor.enable(hasPassword ? { password } : {});
      if (result.error || !result.data || result.data.method !== "totp")
        throw new Error(t("twoFactorFailed"));
      setUri(result.data.totpURI);
      setCodes(result.data.backupCodes ?? []);
      setCopied(false);
      try {
        const QRCode = (await import("qrcode")).default;
        setQr(await QRCode.toDataURL(result.data.totpURI, { margin: 1, width: 220 }));
      } catch {
        setQr(null);
      }
    });
  }
  function verify(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      const result = await authClient.twoFactor.verifyTotp({ code });
      if (result.error) throw new Error(t("twoFactorFailed"));
      setUri(null);
      setQr(null);
      setCode("");
      setPassword("");
      onChange(true);
    }, t("saved"));
  }
  function disable() {
    void task.run(async () => {
      const result = await authClient.twoFactor.disable(hasPassword ? { password } : {});
      if (result.error) throw new Error(t("twoFactorFailed"));
      setPassword("");
      setCodes([]);
      setCopied(false);
      onChange(false);
    }, t("saved"));
  }
  function regenerate() {
    void task.run(async () => {
      const result = await authClient.twoFactor.generateBackupCodes(
        hasPassword ? { password } : {},
      );
      if (result.error) throw new Error(t("twoFactorFailed"));
      setCodes(result.data?.backupCodes ?? []);
      setCopied(false);
    });
  }
  const backup = codes.length > 0 && (
    <div className="flex flex-col gap-3">
      <p className="text-base-content/60 text-sm">{t("backupHint")}</p>
      <ul className="grid gap-1 font-mono text-sm sm:grid-cols-2">
        {codes.map((value) => (
          <li key={value} className="rounded-field bg-base-200 px-2 py-1">
            {value}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="btn btn-ghost btn-sm self-start"
        disabled={task.pending}
        onClick={() =>
          void task.run(async () => {
            await copyText(codes.join("\n"));
            setCopied(true);
          })
        }
      >
        {t(copied ? "copied" : "copy")}
      </button>
    </div>
  );
  return (
    <ProfileSection title={t("twoFactor")} hint={t("twoFactorHint")}>
      {enabled ? (
        <>
          <p className="text-success text-sm">{t("twoFactorEnabled")}</p>
          {backup}
          {passwordField}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={task.pending}
              className="btn btn-outline btn-sm"
              onClick={regenerate}
            >
              {t("regenerateCodes")}
            </button>
            <button
              type="button"
              disabled={task.pending}
              className="btn btn-outline btn-error btn-sm"
              onClick={disable}
            >
              {t("disableTwoFactor")}
            </button>
          </div>
        </>
      ) : uri ? (
        <>
          <p className="text-base-content/60 text-sm">{t("scanQr")}</p>
          {qr && (
            // biome-ignore lint/performance/noImgElement: generated authenticator QR data URL
            <img
              src={qr}
              alt={t("qrAlt")}
              className="size-44 self-start rounded-field bg-white p-1"
            />
          )}
          {secret && <code className="break-all font-mono text-sm">{secret}</code>}
          {backup}
          <form onSubmit={verify} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-medium">{t("verificationCode")}</span>
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                className="input w-full sm:max-w-xs"
                disabled={task.pending}
              />
            </label>
            <button type="submit" className="btn btn-primary self-start" disabled={task.pending}>
              {t("verifyAndEnable")}
            </button>
          </form>
        </>
      ) : (
        <form onSubmit={enable} className="flex flex-col gap-4">
          {passwordField}
          <button type="submit" className="btn btn-outline self-start" disabled={task.pending}>
            {t("enableTwoFactor")}
          </button>
        </form>
      )}
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
