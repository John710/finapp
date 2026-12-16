/** Shared suite footer geometry on public and authenticated pages. */
import { VersionLine } from "@/components/layout/version-line";
import type { ShellLabels } from "@/lib/shell-types";
export function SiteFooter({
  name,
  labels,
  versionEndpoint,
}: {
  name: string;
  labels: ShellLabels;
  versionEndpoint?: string;
}) {
  return (
    <footer className="border-base-300 text-base-content/60 border-t px-4 py-6 text-xs">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center sm:justify-between sm:text-left">
        <p>{labels.footerNote}</p>
        <VersionLine name={name} labels={labels} endpoint={versionEndpoint} />
      </div>
    </footer>
  );
}
