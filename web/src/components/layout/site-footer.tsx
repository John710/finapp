"use client";

/**
 * FinApp web — the footer.
 *
 * The same line as the other apps of the household: a short note about where the data lives, and the
 * version, which is a link to the project.
 */

import { REPOSITORY_URL } from "@/lib/app-links";
import { APP_VERSION } from "@/lib/app-version";
import { useT } from "@/lib/i18n";

export function SiteFooter() {
  const t = useT();

  return (
    <footer className="border-base-300 border-t px-4 py-6 text-base-content/60 text-xs">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center sm:justify-between sm:text-left">
        <p>{t("app.footer")}</p>
        <a
          href={REPOSITORY_URL}
          target="_blank"
          rel="noreferrer"
          className="link link-hover"
          title={t("github.star")}
        >
          FinApp {APP_VERSION}
        </a>
      </div>
    </footer>
  );
}
