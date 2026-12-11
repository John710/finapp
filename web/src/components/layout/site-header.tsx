"use client";

/**
 * FinApp web — the top bar.
 *
 * The same shape as the other apps of the household: the logo on the left (it opens the dashboard),
 * the sections beside it, and on the right the search, the notifications, the account (which carries
 * the language) and the theme — the theme stays rightmost, where the hand expects it.
 */

import { Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CommandPalette } from "@/components/layout/command-palette";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";

// The dashboard is reached through the logo, so it is not listed here (as in HomeHub).
const NAV = [
  { href: "/transactions", key: "nav.transactions" },
  { href: "/accounts", key: "nav.accounts" },
  { href: "/budgets", key: "nav.budgets" },
  { href: "/goals", key: "nav.goals" },
  { href: "/debts", key: "nav.debts" },
  { href: "/recurring", key: "nav.recurring" },
  { href: "/reports", key: "nav.reports" },
  { href: "/tags", key: "nav.tags" },
  { href: "/categories", key: "nav.categories" },
  { href: "/rules", key: "nav.rules" },
];

export function SiteHeader() {
  const t = useT();
  const pathname = usePathname();

  const active = (href: string) => pathname.startsWith(href);

  return (
    <header className="sticky top-0 z-20 border-base-300 border-b bg-base-100/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-4 sm:gap-3">
        <Link
          href="/"
          className="group flex min-w-0 shrink-0 items-center gap-2.5 rounded-field px-1 py-1 font-semibold font-serif text-lg leading-none"
        >
          <Wallet className="size-5 shrink-0 text-primary transition-transform group-hover:-rotate-6" />
          <span className="truncate">FinApp</span>
        </Link>

        <nav className="hidden min-w-0 items-center gap-0.5 overflow-x-auto md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "shrink-0 rounded-field px-2 py-1 text-sm transition-colors",
                active(item.href)
                  ? "bg-base-200 font-medium"
                  : "text-base-content/70 hover:bg-base-200/60 hover:text-base-content",
              )}
            >
              {t(item.key)}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <CommandPalette />
          <NotificationBell />
          <ProfileMenu />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
