"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useT } from "@/i18n/client";
import {
  loadNotificationPreferences,
  notificationGroups,
  notificationSources,
  saveNotificationPreference,
} from "@/lib/notification-preferences-client";
import { ProfileFeedback, ProfileSection, useProfileTask } from "./profile-ui";

export function NotificationPrefsSection() {
  const t = useTranslations("suiteProfile");
  const tr = useT();
  const task = useProfileTask();
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads a fresh copy.
  useEffect(() => {
    const controller = new AbortController();
    void loadNotificationPreferences(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setPrefs(value);
      },
      () => {
        if (!controller.signal.aborted) setLoadError(true);
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function toggle(type: string, enabled: boolean) {
    void task.run(async () => {
      await saveNotificationPreference(type, enabled);
      setPrefs((current) => ({ ...current, [type]: enabled }));
    });
  }

  return (
    <ProfileSection title={t("notificationSources")} hint={t("notificationSourcesHint")}>
      {prefs ? (
        <div className="flex flex-col gap-3">
          {notificationGroups.map((group) => {
            const open = expanded[group.id] === true;
            return (
              <div key={group.id} className="flex flex-col gap-1">
                <button
                  type="button"
                  className="flex w-full items-center gap-1.5 text-left"
                  aria-expanded={open}
                  onClick={() => setExpanded((current) => ({ ...current, [group.id]: !open }))}
                >
                  <ChevronDown
                    className={`size-4 shrink-0 text-base-content/50 transition-transform ${open ? "" : "-rotate-90"}`}
                    aria-hidden
                  />
                  <span className="font-medium text-base-content/60 text-xs uppercase tracking-wide">
                    {tr(group.labelKey)}
                  </span>
                </button>
                {open && (
                  <ul className="flex flex-col">
                    {notificationSources
                      .filter((entry) => entry.group === group.id)
                      .map((entry) => (
                        <li key={entry.type}>
                          <label className="flex items-center gap-3 rounded-field px-1 py-1.5">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm">{tr(entry.labelKey)}</span>
                              <span className="block text-base-content/55 text-xs">
                                {tr(entry.hintKey)}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              className="toggle toggle-primary toggle-sm shrink-0"
                              checked={prefs[entry.type] ?? entry.defaultEnabled !== false}
                              disabled={task.pending}
                              onChange={(event) => toggle(entry.type, event.target.checked)}
                              aria-label={tr(entry.labelKey)}
                            />
                          </label>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            );
          })}
          <ProfileFeedback error={task.error} message={task.message} reveal />
        </div>
      ) : loadError ? (
        <div className="flex items-center justify-between gap-3">
          <ProfileFeedback error={t("error")} message={null} />
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              setLoadError(false);
              setAttempt((value) => value + 1);
            }}
          >
            {t("retry")}
          </button>
        </div>
      ) : (
        <div role="status" aria-label={t("loading")} className="skeleton h-16 w-full" />
      )}
    </ProfileSection>
  );
}
