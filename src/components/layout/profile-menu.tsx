"use client";

/** Shared suite account menu. Identity, routes and operations are supplied by thin application adapters. */
import { CircleAlert, CircleHelp, LogOut, Settings, Star, UserRound } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { HelpDialog } from "@/components/layout/help-dialog";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Tooltip } from "@/components/tooltip";
import type { HelpGroup, LocaleControl, ShellLabels } from "@/lib/shell-types";
import { useDismissable } from "@/lib/use-dismissable";
export function ProfileMenu({
  name,
  image,
  labels,
  profileHref,
  settingsHref,
  repositoryHref,
  issuesHref,
  documentationHref,
  helpGroups,
  onSignOut,
  ...localeControl
}: LocaleControl & {
  name: string;
  image?: string | null;
  labels: ShellLabels;
  profileHref: string;
  settingsHref: string;
  repositoryHref: string;
  issuesHref: string;
  documentationHref: string;
  helpGroups: readonly HelpGroup[];
  onSignOut: () => Promise<void>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const helpOpener = useRef<HTMLElement | null>(null);
  const menu = useDismissable(() => trigger.current?.focus());
  const [helpOpen, setHelpOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [error, setError] = useState(false);
  const openHelp = useCallback(() => {
    helpOpener.current = menu.open
      ? trigger.current
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    menu.close();
    setHelpOpen(true);
  }, [menu.open, menu.close]);
  useEffect(() => {
    if (!helpOpen && helpOpener.current?.isConnected) {
      helpOpener.current.focus();
      helpOpener.current = null;
    }
  }, [helpOpen]);
  async function signOut() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(false);
    try {
      await onSignOut();
      menu.close();
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const rowClass =
    "flex items-center gap-3 rounded-field px-3 py-2 text-sm transition-colors hover:bg-base-200";
  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={name}>
        <button
          ref={trigger}
          type="button"
          className="btn btn-ghost btn-sm btn-circle"
          aria-label={labels.profile}
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          {image ? (
            // biome-ignore lint/performance/noImgElement: user avatars are served dynamically by the application
            <img src={image} alt={name} className="size-6 rounded-full object-cover" />
          ) : (
            <UserRound className="size-5" />
          )}
        </button>
      </Tooltip>
      {menu.open && (
        <div className="card card-border bg-base-100 absolute right-0 z-30 mt-2 w-64 overflow-hidden shadow-lg">
          <div className="border-base-300 flex items-center gap-3 border-b px-4 py-3">
            <span className="bg-primary/15 text-primary flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full">
              {image ? (
                // biome-ignore lint/performance/noImgElement: user avatars are served dynamically by the application
                <img src={image} alt={name} className="size-9 object-cover" />
              ) : (
                <UserRound className="size-5" aria-hidden />
              )}
            </span>
            <span className="min-w-0 truncate text-sm font-medium">{name}</span>
          </div>
          <ul className="flex flex-col p-1.5">
            <li>
              <Link href={profileHref} className={rowClass} onClick={menu.close}>
                <UserRound className="text-base-content/60 size-4" aria-hidden />
                {labels.profile}
              </Link>
            </li>
            <li>
              <Link href={settingsHref} className={rowClass} onClick={menu.close}>
                <Settings className="text-base-content/60 size-4" aria-hidden />
                {labels.settings}
              </Link>
            </li>
            <li>
              <a
                href={repositoryHref}
                target="_blank"
                rel="noreferrer"
                className={rowClass}
                onClick={menu.close}
              >
                <Star className="text-base-content/60 size-4" aria-hidden />
                {labels.star}
              </a>
            </li>
            <li>
              <a
                href={issuesHref}
                target="_blank"
                rel="noreferrer"
                className={rowClass}
                onClick={menu.close}
              >
                <CircleAlert className="text-base-content/60 size-4" aria-hidden />
                {labels.reportIssue}
              </a>
            </li>
            <li>
              <button type="button" className={`w-full text-left ${rowClass}`} onClick={openHelp}>
                <CircleHelp className="text-base-content/60 size-4" aria-hidden />
                {labels.help}
              </button>
            </li>
            <li className="border-base-300 mt-1 border-t pt-1">
              <LocaleSwitcher
                {...localeControl}
                labels={labels}
                variant="row"
                onChanged={menu.close}
              />
            </li>
          </ul>
          <div className="border-base-300 border-t p-1.5">
            <button
              type="button"
              disabled={pending}
              onClick={() => void signOut()}
              className={`text-error w-full gap-3 text-left disabled:opacity-60 ${rowClass}`}
            >
              {pending ? (
                <span className="loading loading-spinner loading-xs" aria-hidden />
              ) : (
                <LogOut className="size-4" aria-hidden />
              )}
              {labels.signOut}
            </button>
          </div>
          {error && (
            <p role="alert" className="text-error px-3 py-2 text-sm">
              {labels.error}
            </p>
          )}
        </div>
      )}
      <HelpDialog
        open={helpOpen}
        onOpen={openHelp}
        onClose={() => setHelpOpen(false)}
        labels={labels}
        groups={helpGroups}
        documentationHref={documentationHref}
      />
    </div>
  );
}
