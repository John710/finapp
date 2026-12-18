"use client";

/**
 * FinApp web — the per-source notification switches of the profile.
 *
 * Every source the jobs can raise (lib/server/notify-types.ts) gets a switch, grouped by area;
 * flipping one saves immediately (a single-type PATCH that merges server-side) and the
 * server drops the muted sources in notify(), across all channels. Absent means on, so a
 * source added later rings until the owner turns it off here.
 */

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/i18n/client";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_SOURCES,
  type NotificationPrefs,
} from "@/lib/server/notify-types";

export function NotificationPrefsSection() {
  const t = useT();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [error, setError] = useState(false);
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await api<{ prefs?: NotificationPrefs }>("/users/notification-prefs");
        if (active) setPrefs(data.prefs ?? {});
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function toggle(type: string, enabled: boolean) {
    const previous = prefs;
    setError(false);
    setPrefs((current) => ({ ...(current ?? {}), [type]: enabled }));
    try {
      await api("/users/notification-prefs", {
        method: "PATCH",
        body: { prefs: { [type]: enabled } },
      });
    } catch {
      setPrefs(previous);
      setError(true);
    }
  }

  if (prefs === null && !error) return null;

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="font-semibold font-serif text-lg">{t("profile.notificationsPrefsTitle")}</h2>
        <p className="text-base-content/60 text-sm">{t("profile.notificationsPrefsHint")}</p>
      </div>

      <div className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 px-4 py-3">
        {NOTIFICATION_GROUPS.map((group) => {
          const isClosed = closed[group.id] === true;
          return (
            <div key={group.id} className="flex flex-col gap-1">
              <button
                type="button"
                className="flex w-full items-center gap-1.5 text-left"
                aria-expanded={!isClosed}
                onClick={() => setClosed((current) => ({ ...current, [group.id]: !isClosed }))}
              >
                <ChevronDown
                  className={`size-4 shrink-0 text-base-content/50 transition-transform ${isClosed ? "-rotate-90" : ""}`}
                  aria-hidden
                />
                <span className="font-medium text-base-content/60 text-xs uppercase tracking-wide">
                  {t(group.labelKey)}
                </span>
              </button>
              {!isClosed && (
                <ul className="flex flex-col">
                  {NOTIFICATION_SOURCES.filter((entry) => entry.group === group.id).map((entry) => (
                    <li
                      key={entry.type}
                      className="flex items-center gap-3 rounded-field px-1 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{t(entry.labelKey)}</p>
                        <p className="text-base-content/55 text-xs">{t(entry.hintKey)}</p>
                      </div>
                      <input
                        type="checkbox"
                        className="toggle toggle-primary toggle-sm shrink-0"
                        checked={prefs?.[entry.type] !== false}
                        onChange={(event) => void toggle(entry.type, event.target.checked)}
                        aria-label={t(entry.labelKey)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="text-error text-sm">
          {t("common.error")}
        </p>
      )}
    </section>
  );
}
