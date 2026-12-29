import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { SettingsAnchorFocus } from "./settings-anchor-focus";

export function SettingsSubpage({
  title,
  backLabel,
  backHref = "/settings#settings-sections",
  children,
}: {
  title: string;
  backLabel: string;
  backHref?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href={backHref} className="btn btn-ghost btn-sm self-start">
        <ArrowLeft className="size-4" aria-hidden />
        {backLabel}
      </Link>
      <h1 id="settings-page-title" tabIndex={-1} className="font-semibold font-serif text-2xl">
        {title}
      </h1>
      <SettingsAnchorFocus titleId="settings-page-title" />
      {children}
    </div>
  );
}
