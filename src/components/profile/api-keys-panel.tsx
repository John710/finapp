"use client";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/providers/confirm-provider";
import { copyText } from "@/lib/clipboard";
import type { ProfileApiKey } from "@/lib/profile-contract";
import {
  ProfileFeedback,
  ProfileSection,
  profileDate,
  profileMutation,
  useProfileTask,
} from "./profile-ui";
export function ApiKeysPanel({
  keys,
  onChange,
}: {
  keys: ProfileApiKey[];
  onChange: (keys: ProfileApiKey[]) => void;
}) {
  const t = useTranslations("suiteProfile");
  const locale = useLocale();
  const task = useProfileTask();
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const receipt = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (secret) receipt.current?.scrollIntoView({ block: "nearest" });
  }, [secret]);
  function create(event: FormEvent) {
    event.preventDefault();
    void task.run(async () => {
      const created = await profileMutation<{ key: ProfileApiKey; onceSecret: string }>(
        "/api/profile/api-keys",
        "POST",
        { name: name.trim() },
      );
      onChange([created.key, ...keys]);
      setSecret(created.onceSecret);
      setCopied(false);
      setName("");
    });
  }
  async function revoke(key: ProfileApiKey) {
    if (!(await confirm({ description: t("revokeKeyConfirm", { name: key.name }), danger: true })))
      return;
    await task.run(async () => {
      await profileMutation(
        `/api/profile/api-keys/${encodeURIComponent(String(key.id))}`,
        "DELETE",
      );
      onChange(keys.filter((one) => one.id !== key.id));
    }, t("saved"));
  }
  return (
    <ProfileSection title={t("apiKeys")} hint={t("apiKeysHint")}>
      <form onSubmit={create} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
          <span className="font-medium">{t("keyName")}</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
            disabled={task.pending}
            className="input w-full"
          />
        </label>
        <button type="submit" disabled={task.pending || !name.trim()} className="btn btn-primary">
          {t("createKey")}
        </button>
      </form>
      {secret && (
        <div ref={receipt} className="flex scroll-my-24 flex-col gap-2 rounded-box bg-base-200 p-3">
          <p className="text-sm">{t("onceSecretHint")}</p>
          <code className="break-all font-mono text-sm">{secret}</code>
          <button
            type="button"
            className="btn btn-ghost btn-sm self-start"
            disabled={task.pending}
            onClick={() =>
              void task.run(async () => {
                await copyText(secret);
                setCopied(true);
              })
            }
          >
            {t(copied ? "copied" : "copy")}
          </button>
        </div>
      )}
      {keys.length ? (
        <ul className="flex flex-col divide-y divide-base-300">
          {keys.map((key) => (
            <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="break-words font-medium text-sm">
                  {key.name}
                  {key.last4 && (
                    <span className="ml-2 font-mono text-base-content/60 text-xs">
                      …{key.last4}
                    </span>
                  )}
                </span>
                <span className="text-base-content/60 text-xs">
                  {t("keyCreated", { date: profileDate(key.createdAt, locale) })}
                </span>
                <span className="text-base-content/60 text-xs">
                  {key.lastUsedAt
                    ? t("keyUsed", { date: profileDate(key.lastUsedAt, locale) })
                    : t("keyUnused")}
                </span>
              </div>
              <button
                type="button"
                disabled={task.pending}
                className="btn btn-outline btn-error btn-sm"
                onClick={() => void revoke(key)}
              >
                {t("revoke")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base-content/60 text-sm">{t("noApiKeys")}</p>
      )}
      <ProfileFeedback {...task} reveal />
    </ProfileSection>
  );
}
