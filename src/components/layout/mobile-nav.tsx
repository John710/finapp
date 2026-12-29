"use client";

import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarCheck,
  House,
  List,
  Plus,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { type MobileTab, MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { DialogShell } from "@/components/ui/dialog-shell";
import { useT } from "@/i18n/client";

const planning = [
  "/planning",
  "/budgets",
  "/goals",
  "/recurring",
  "/debts",
  "/reports",
  "/categories",
  "/tags",
  "/rules",
];
const actions = [
  { kind: "expense", label: "categories.types.expense", icon: ArrowUpRight },
  { kind: "income", label: "categories.types.income", icon: ArrowDownLeft },
  { kind: "transfer", label: "transactions.types.transfer", icon: ArrowLeftRight },
] as const;

export function MobileNav() {
  const t = useT();
  const pathname = usePathname();
  const [query, setQuery] = useState<string | null>(null);
  const tabs: MobileTab[] = [
    { id: "home", href: "/", label: t("nav.dashboard"), icon: House, active: pathname === "/" },
    {
      id: "transactions",
      href: "/transactions",
      label: t("nav.transactions"),
      icon: List,
      active: pathname === "/transactions",
    },
    {
      id: "add",
      label: t("common.add"),
      icon: Plus,
      primary: true,
      popup: "dialog",
      expanded: query !== null,
      onClick: () => setQuery(pathname === "/transactions" ? window.location.search : ""),
    },
    {
      id: "accounts",
      href: "/accounts",
      label: t("nav.accounts"),
      icon: Wallet,
      active: pathname === "/accounts" || pathname.startsWith("/accounts/"),
    },
    {
      id: "planning",
      href: "/planning",
      label: t("mobileNav.planningShort"),
      icon: CalendarCheck,
      active: planning.some((area) => pathname === area || pathname.startsWith(`${area}/`)),
    },
  ];
  return (
    <>
      <MobileTabBar label={t("shell.navigation")} tabs={tabs} />
      {query !== null && (
        <DialogShell
          title={t("transactions.add")}
          closeLabel={t("common.close")}
          onClose={() => setQuery(null)}
        >
          <div className="grid gap-2">
            {actions.map(({ kind, label, icon: Icon }) => {
              const params = new URLSearchParams(query);
              params.set("new", "1");
              params.set("entry", kind);
              return (
                <Link
                  key={kind}
                  className="btn btn-outline justify-start"
                  href={`/transactions?${params}`}
                  onClick={() => setQuery(null)}
                >
                  <Icon className="size-4" aria-hidden /> {t(label)}
                </Link>
              );
            })}
          </div>
        </DialogShell>
      )}
    </>
  );
}
