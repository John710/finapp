"use client";
import { useLocale, useTranslations } from "next-intl";
import { useConfirm } from "@/components/providers/confirm-provider";
import type { ProfileSession } from "@/lib/profile-contract";
import {
  ProfileFeedback,
  ProfileSection,
  profileDate,
  profileMutation,
  useProfileTask,
} from "./profile-ui";
export function SessionsSection({
  sessions,
  reauthenticationRequired,
  onChange,
  onCurrentRevoked,
}: {
  sessions: ProfileSession[];
  reauthenticationRequired?: boolean;
  onChange: (sessions: ProfileSession[]) => void;
  onCurrentRevoked: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("suiteProfile");
  const task = useProfileTask();
  const confirm = useConfirm();
  async function revoke(session: ProfileSession) {
    if (!(await confirm({ description: t("revokeSessionConfirm"), danger: true }))) return;
    await task.run(async () => {
      await profileMutation(
        `/api/profile/session-list/${encodeURIComponent(session.id)}`,
        "DELETE",
      );
      onChange(sessions.filter((one) => one.id !== session.id));
      if (session.current) onCurrentRevoked();
    }, t("saved"));
  }
  async function others() {
    if (!(await confirm({ description: t("revokeOthersConfirm"), danger: true }))) return;
    await task.run(async () => {
      await profileMutation("/api/profile/session-list", "DELETE");
      onChange(sessions.filter((session) => session.current));
    }, t("saved"));
  }
  if (reauthenticationRequired) {
    return (
      <ProfileSection title={t("sessions")} hint={t("sessionsHint")}>
        <p className="text-base-content/60 text-sm">{t("sessionsReauthenticate")}</p>
      </ProfileSection>
    );
  }
  return (
    <ProfileSection title={t("sessions")} hint={t("sessionsHint")}>
      {sessions.length ? (
        <ul className="flex flex-col divide-y divide-base-300">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="break-words font-medium text-sm">
                  {session.device || t("unknownDevice")}
                  {session.current && (
                    <span className="badge badge-primary badge-sm ml-2">{t("currentSession")}</span>
                  )}
                </span>
                {session.ipAddress && (
                  <span className="break-all font-mono text-base-content/60 text-xs">
                    {session.ipAddress}
                  </span>
                )}
                <span className="text-base-content/60 text-xs">
                  {t("sessionStarted", { date: profileDate(session.createdAt, locale) })}
                </span>
                <span className="text-base-content/60 text-xs">
                  {t("sessionActive", { date: profileDate(session.lastActiveAt, locale) })}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-error btn-sm"
                disabled={task.pending}
                onClick={() => void revoke(session)}
              >
                {t(session.current ? "signOut" : "revoke")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base-content/60 text-sm">{t("noSessions")}</p>
      )}
      <button
        type="button"
        className="btn btn-outline btn-error btn-sm self-start"
        disabled={task.pending || !sessions.some((session) => !session.current)}
        onClick={() => void others()}
      >
        {t("revokeOthers")}
      </button>
      <ProfileFeedback {...task} />
    </ProfileSection>
  );
}
