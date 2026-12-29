"use client";
import { UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { AuthFieldInput } from "@/components/auth/account-form";
import { useConfirm } from "@/components/providers/confirm-provider";
import type { ProfileIdentity } from "@/lib/profile-contract";
import { AVATAR_MAX_BYTES, AVATAR_MIME_TYPES } from "@/lib/profile-contract";
import {
  ProfileFeedback,
  ProfileSection,
  profileMutation,
  profileUpdated,
  useProfileTask,
} from "./profile-ui";
export function IdentitySection({
  identity,
  onChange,
  role,
  usernameRequired = false,
}: {
  identity: ProfileIdentity;
  onChange: (identity: ProfileIdentity) => void;
  role: string;
  usernameRequired?: boolean;
}) {
  const t = useTranslations("suiteProfile");
  const router = useRouter();
  const task = useProfileTask();
  const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(identity.displayName);
  const [username, setUsername] = useState(identity.username ?? "");
  function update(next: ProfileIdentity) {
    onChange(next);
    profileUpdated(next);
    router.refresh();
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const login = username.trim();
    void task.run(async () => {
      const next = await profileMutation<ProfileIdentity>("/api/profile/identity", "PATCH", {
        displayName: name.trim(),
        username: login === (identity.username ?? "") ? undefined : login || null,
      });
      setName(next.displayName);
      setUsername(next.username ?? "");
      update(next);
    }, t("saved"));
  }
  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selected = file.current?.files?.[0];
    if (!selected) return;
    if (
      selected.size > AVATAR_MAX_BYTES ||
      !AVATAR_MIME_TYPES.some((type) => type === selected.type)
    ) {
      task.setError(t("invalidAvatar"));
      return;
    }
    void task.run(async () => {
      const body = new FormData();
      body.set("file", selected);
      const next = await profileMutation<ProfileIdentity>("/api/profile/avatar", "POST", body);
      update(next);
      if (file.current) file.current.value = "";
    }, t("saved"));
  }
  async function remove() {
    if (!(await confirm({ description: t("removeAvatarConfirm"), danger: true }))) return;
    await task.run(
      async () => update(await profileMutation<ProfileIdentity>("/api/profile/avatar", "DELETE")),
      t("saved"),
    );
  }
  return (
    <ProfileSection title={t("details")} hint={t("detailsHint")}>
      <form onSubmit={upload} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-base-200 text-base-content/50">
          {identity.avatarUrl ? (
            // biome-ignore lint/performance/noImgElement: authenticated dynamically generated avatar
            <img
              src={identity.avatarUrl}
              alt={identity.displayName}
              className="size-full object-cover"
            />
          ) : (
            <UserRound className="size-8" aria-hidden />
          )}
        </span>
        <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
          <span className="font-medium">{t("avatar")}</span>
          <input
            ref={file}
            type="file"
            accept={AVATAR_MIME_TYPES.join(",")}
            className="file-input w-full"
            disabled={task.pending}
          />
        </label>
        <button type="submit" className="btn btn-outline btn-sm" disabled={task.pending}>
          {t("upload")}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={task.pending || !identity.avatarUrl}
          onClick={() => void remove()}
        >
          {t("remove")}
        </button>
      </form>
      <div className="grid gap-4 sm:grid-cols-2">
        <AuthFieldInput
          field={{
            name: "email",
            label: t("email"),
            type: "text",
            defaultValue: identity.email ?? t("noEmail"),
            readOnly: true,
          }}
        />
        <AuthFieldInput
          field={{ name: "role", label: t("role"), defaultValue: role, readOnly: true }}
        />
      </div>
      <form onSubmit={save} className="flex flex-col gap-4">
        <fieldset disabled={task.pending} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">{t("displayName")}</span>
            <input
              name="displayName"
              className="input w-full"
              autoComplete="name"
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">{t("username")}</span>
            <input
              name="username"
              className="input w-full"
              autoComplete="username"
              required={usernameRequired}
              pattern={username === (identity.username ?? "") ? undefined : "[a-zA-Z0-9_.]{3,30}"}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
        </fieldset>
        <button type="submit" disabled={task.pending} className="btn btn-primary self-start">
          {t("save")}
        </button>
      </form>
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
