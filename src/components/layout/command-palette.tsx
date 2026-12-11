"use client";

/**
 * FinApp web — the search (Ctrl/Cmd+K).
 *
 * The same shape as the other apps of the household: a magnifier in the top bar, and a window that
 * finds a screen by its name. It is the fastest way between the sections on a phone, where the top
 * bar keeps only the icons.
 */

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import { useT } from "@/lib/i18n";

/** Quick actions, above the sections in the results. */
const ACTIONS = [{ href: "/transactions?new=1", key: "command_palette.new_transaction" }];

const SECTIONS = [
  { href: "/", key: "nav.dashboard" },
  { href: "/transactions", key: "nav.transactions" },
  { href: "/accounts", key: "nav.accounts" },
  { href: "/budgets", key: "nav.budgets" },
  { href: "/goals", key: "nav.goals" },
  { href: "/debts", key: "nav.debts" },
  { href: "/recurring", key: "nav.recurring" },
  { href: "/recurring/calendar", key: "nav.calendar" },
  { href: "/reports", key: "nav.reports" },
  { href: "/tags", key: "nav.tags" },
  { href: "/categories", key: "nav.categories" },
  { href: "/rules", key: "nav.rules" },
  { href: "/profile", key: "profile.title" },
  { href: "/settings", key: "nav.settings" },
];

export function CommandPalette() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // The shortcut works on every page.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const items = [
      // The actions first: they are what a person reaches for with the keyboard.
      ...ACTIONS.map((action) => ({ href: action.href, label: t(action.key) })),
      ...SECTIONS.map((section) => ({ href: section.href, label: t(section.key) })),
    ];
    return term ? items.filter((item) => item.label.toLowerCase().includes(term)) : items;
  }, [query, t]);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <Tooltip label={t("common.search")}>
        <button
          type="button"
          className="btn btn-ghost btn-circle btn-sm"
          aria-label={t("common.search")}
          onClick={() => setOpen(true)}
        >
          <Search className="size-4" />
        </button>
      </Tooltip>

      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop closes the window
        <div
          className="fixed inset-0 z-[75] flex items-start justify-center bg-black/40 p-4 pt-24"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("common.search")}
            className="flex w-full max-w-md flex-col overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-lg"
          >
            <input
              ref={inputRef}
              className="input w-full border-0 border-base-300 border-b bg-transparent focus:outline-none"
              placeholder={t("command_palette.placeholder")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && results[0]) go(results[0].href);
              }}
            />
            {results.length === 0 ? (
              <p className="px-4 py-3 text-base-content/60 text-sm">{t("common.empty")}</p>
            ) : (
              <ul className="flex max-h-80 flex-col overflow-y-auto p-1.5">
                {results.map((section) => (
                  <li key={section.href}>
                    <button
                      type="button"
                      className="flex w-full items-center rounded-field px-3 py-2 text-left text-sm transition-colors hover:bg-base-200"
                      onClick={() => go(section.href)}
                    >
                      {section.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}
