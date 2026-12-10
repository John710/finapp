"use client";

/** FinApp web — the language switch (ru/en), kept in localStorage and applied to the account. */

import { Languages } from "lucide-react";
import { Tooltip } from "@/components/tooltip";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/cn";
import { LOCALES, useI18n } from "@/lib/i18n";
import { useDismissable } from "@/lib/use-dismissable";

const NAMES: Record<string, string> = { ru: "Русский", en: "English" };

export function LanguageMenu() {
  const { locale, setLocale, t } = useI18n();
  const { user, reload } = useAuth();
  const menu = useDismissable<HTMLDivElement>();

  async function choose(next: string) {
    setLocale(next === "en" ? "en" : "ru");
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

  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={t("settings.language")}>
        <button
          type="button"
          className="btn btn-ghost btn-circle btn-sm"
          aria-label={t("settings.language")}
          onClick={menu.toggle}
        >
          <Languages className="size-4" />
        </button>
      </Tooltip>
      {menu.open && (
        <div className="absolute right-0 z-30 mt-1 flex w-40 flex-col rounded-box border border-base-300 bg-base-100 p-1 shadow-lg">
          {LOCALES.map((item) => (
            <button
              key={item}
              type="button"
              className={cn(
                "rounded-field px-2 py-1.5 text-left text-sm hover:bg-base-200",
                item === locale && "bg-base-200 font-medium",
              )}
              onClick={() => void choose(item)}
            >
              {NAMES[item]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
