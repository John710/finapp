"use client";

/**
 * FinApp web — the footer.
 *
 * The same line as the other apps of the household: a short note about where the data lives, and
 * the version beside the GitHub mark, which announces a newer release when there is one.
 */

import { VersionLine } from "@/components/layout/version-line";
import { useT } from "@/lib/i18n";

export function SiteFooter() {
  const t = useT();

  return (
    <footer className="border-base-300 border-t px-4 py-6 text-base-content/60 text-xs">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center sm:justify-between sm:text-left">
        <p>{t("app.footer")}</p>
        <VersionLine />
      </div>
    </footer>
  );
}
