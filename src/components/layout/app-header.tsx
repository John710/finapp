"use client";
import { Wallet } from "lucide-react";
import { HeaderAccount } from "@/components/layout/account-controls";
import { CommandPalette } from "@/components/layout/command-palette";
import { HeaderNotifications } from "@/components/layout/header-notifications";
import { SiteHeader } from "@/components/layout/site-header";
import { useT } from "@/lib/i18n";
import { shellLabels } from "@/lib/shell-types";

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
export function AppHeader() {
  const t = useT();
  return (
    <SiteHeader
      name="FinApp"
      homeHref="/"
      icon={<Wallet className="size-5 shrink-0" aria-hidden />}
      links={NAV.map((item) => ({ href: item.href, label: t(item.key) }))}
      labels={shellLabels((key) => t(`shell.${key}`))}
      search={<CommandPalette />}
      bell={<HeaderNotifications />}
      account={<HeaderAccount />}
    />
  );
}
