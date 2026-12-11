"use client";

/**
 * FinApp web — the account menu.
 *
 * The same shape as the other apps of the household: the person's name, the profile and the
 * settings, the help, the project on GitHub, the language (a collapsible sub-list, so many
 * languages do not unfold at once) and the sign-out.
 */

import {
  Check,
  ChevronDown,
  CircleAlert,
  CircleHelp,
  Languages,
  LogOut,
  Settings,
  Star,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/avatar";
import { HelpDialog } from "@/components/layout/help-dialog";
import { Tooltip } from "@/components/tooltip";
import { ISSUES_URL, REPOSITORY_URL } from "@/lib/app-version";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { LOCALES, localeName, normalizeLocale, useI18n } from "@/lib/i18n";
import { useDismissable } from "@/lib/use-dismissable";

export function ProfileMenu() {
  const { t, locale, setLocale } = useI18n();
  const { user, signOut, reload } = useAuth();
  const menu = useDismissable<HTMLDivElement>();
  const [langOpen, setLangOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const openHelp = useCallback(() => {
    menu.close();
    setHelpOpen(true);
  }, [menu.close]);

  // The closed menu also folds the language list.
  useEffect(() => {
    if (!menu.open) setLangOpen(false);
  }, [menu.open]);

  async function choose(next: string) {
    setLocale(normalizeLocale(next));
    menu.close();
    // The account keeps its own language (used by e-mails and server messages).
    if (user && user.language !== next) {
      try {
        await fetch("/api/v1/users/settings", {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ language: next }),
        });
        await reload();
      } catch {
        // The interface language is already applied; the account keeps the old one.
      }
    }
  }

  const login = user?.login ?? "";

  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={login}>
        <button
          type="button"
          className="btn btn-ghost btn-circle btn-sm"
          aria-label={t("nav.settings")}
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          <Avatar login={login} hasAvatar={Boolean(user?.avatar_set)} className="size-6 text-xs" />
        </button>
      </Tooltip>

      {menu.open && (
        <div className="absolute right-0 z-30 mt-2 flex w-60 flex-col rounded-box border border-base-300 bg-base-100 p-1.5 shadow-lg">
          <span className="truncate border-base-300 border-b px-3 py-2 font-medium text-sm">
            {login}
          </span>

          <Link
            href="/profile"
            className="mt-1 flex items-center gap-3 rounded-field px-3 py-2 text-sm transition-colors hover:bg-base-200"
            onClick={menu.close}
          >
            <UserRound className="size-4 text-base-content/60" aria-hidden="true" />
            {t("profile.title")}
          </Link>
          <Link
            href="/settings"
            className="flex items-center gap-3 rounded-field px-3 py-2 text-sm transition-colors hover:bg-base-200"
            onClick={menu.close}
          >
            <Settings className="size-4 text-base-content/60" aria-hidden="true" />
            {t("nav.settings")}
          </Link>
          <a
            href={REPOSITORY_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 rounded-field px-3 py-2 text-sm transition-colors hover:bg-base-200"
            onClick={menu.close}
          >
            <Star className="size-4 text-base-content/60" aria-hidden="true" />
            {t("github.star")}
          </a>
          <a
            href={ISSUES_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 rounded-field px-3 py-2 text-sm transition-colors hover:bg-base-200"
            onClick={menu.close}
          >
            <CircleAlert className="size-4 text-base-content/60" aria-hidden="true" />
            {t("github.issue")}
          </a>
          <button
            type="button"
            className="flex items-center gap-3 rounded-field px-3 py-2 text-left text-sm transition-colors hover:bg-base-200"
            onClick={openHelp}
          >
            <CircleHelp className="size-4 text-base-content/60" aria-hidden="true" />
            {t("help.title")}
          </button>

          <button
            type="button"
            className="mt-1 flex w-full items-center gap-3 rounded-field border-base-300 border-t px-3 py-2 pt-3 text-left text-sm transition-colors hover:bg-base-200"
            aria-expanded={langOpen}
            onClick={() => setLangOpen((value) => !value)}
          >
            <Languages className="size-4 text-base-content/60" aria-hidden="true" />
            <span className="flex-1">{t("settings.language")}</span>
            <span className="text-base-content/60 text-xs uppercase">{locale}</span>
            <ChevronDown
              className={cn(
                "size-4 text-base-content/60 transition-transform",
                langOpen && "rotate-180",
              )}
              aria-hidden="true"
            />
          </button>
          {langOpen && (
            <ul className="flex flex-col pl-6">
              {LOCALES.map((item) => (
                <li key={item}>
                  <button
                    type="button"
                    onClick={() => void choose(item)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-field px-3 py-2 text-left text-sm transition-colors hover:bg-base-200",
                      item === locale && "bg-base-200 font-medium",
                    )}
                  >
                    {localeName(item)}
                    {item === locale && <Check className="size-4" aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            className="mt-1 flex w-full items-center gap-3 rounded-field border-base-300 border-t px-3 py-2 pt-3 text-left text-sm text-error transition-colors hover:bg-base-200"
            onClick={() => void signOut()}
          >
            <LogOut className="size-4" aria-hidden="true" />
            {t("auth.logout")}
          </button>
        </div>
      )}

      <HelpDialog open={helpOpen} onOpen={openHelp} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
