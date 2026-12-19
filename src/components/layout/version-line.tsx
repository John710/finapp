"use client";
import { Tooltip } from "@/components/tooltip";

/** Shared suite version line. The application's version/repository are data supplied by app-version. */
import { useEffect, useState } from "react";
import { APP_VERSION, isNewer, LATEST_RELEASE_URL, REPOSITORY_URL } from "@/lib/app-version";
import type { ShellLabels } from "@/lib/shell-types";

export function VersionLine({
  name,
  labels,
  endpoint = "/api/version",
}: {
  name: string;
  labels: ShellLabels;
  endpoint?: string;
}) {
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLatest(null);
    void (async () => {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) return;
        const data = (await response.json()) as { latest?: unknown };
        if (
          !controller.signal.aborted &&
          typeof data.latest === "string" &&
          isNewer(data.latest, APP_VERSION)
        )
          setLatest(data.latest);
      } catch {
        /* Offline instances keep their current version visible. */
      }
    })();
    return () => controller.abort();
  }, [endpoint]);
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5">
      <Tooltip label={labels.project} className="inline-flex">
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          className="link link-hover inline-flex items-center gap-x-1"
        >
          <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden className="size-3.5">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
          {`${name} ${APP_VERSION}`}
        </a>
      </Tooltip>
      {latest !== null && (
        <>
          <span aria-hidden>·</span>
          <Tooltip label={labels.project} className="inline-flex">
            <a
              href={LATEST_RELEASE_URL}
              target="_blank"
              rel="noreferrer"
              className="link link-hover text-warning font-medium"
            >{`${labels.updateAvailable} ${latest}`}</a>
          </Tooltip>
        </>
      )}
    </span>
  );
}
