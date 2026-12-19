"use client";
/** FinApp search data and navigation commands for the suite palette. */
import { useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  CommandPalette,
  CommandPaletteButton,
  paletteLabels,
  type PaletteItem,
  type PaletteSection,
} from "./command-palette";
import { api } from "@/lib/api";
import { matchesQuery } from "@/lib/search";
import {
  Activity,
  ArrowLeftRight,
  CalendarDays,
  CircleDollarSign,
  LayoutGrid,
  type LucideIcon,
  PieChart,
  Repeat,
  Search,
  Settings,
  Shapes,
  Tag,
  Target,
  UserRound,
  Wallet,
} from "lucide-react";

const ACTIONS = [{ href: "/transactions?new=1", key: "command_palette.new_transaction" }];

const SECTIONS: { href: string; key: string; icon: LucideIcon }[] = [
  { href: "/", key: "nav.dashboard", icon: LayoutGrid },
  { href: "/transactions", key: "nav.transactions", icon: ArrowLeftRight },
  { href: "/accounts", key: "nav.accounts", icon: Wallet },
  { href: "/budgets", key: "nav.budgets", icon: PieChart },
  { href: "/goals", key: "nav.goals", icon: Target },
  { href: "/debts", key: "nav.debts", icon: CircleDollarSign },
  { href: "/recurring", key: "nav.recurring", icon: Repeat },
  { href: "/recurring/calendar", key: "nav.calendar", icon: CalendarDays },
  { href: "/reports", key: "nav.reports", icon: Activity },
  { href: "/tags", key: "nav.tags", icon: Tag },
  { href: "/categories", key: "nav.categories", icon: Shapes },
  { href: "/rules", key: "nav.rules", icon: LayoutGrid },
  { href: "/profile", key: "profile.title", icon: UserRound },
  { href: "/settings", key: "nav.settings", icon: Settings },
];

const GROUP_LABEL_KEYS: Record<string, string> = {
  accounts: "search.groupAccounts",
  categories: "search.groupCategories",
  tags: "search.groupTags",
  transactions: "search.groupTransactions",
  budgets: "search.groupBudgets",
  debts: "search.groupDebts",
  goals: "search.groupGoals",
  recurring: "search.groupRecurring",
  commands: "search.groupCommands",
  recents: "search.groupRecents",
};

const GROUP_ICONS: Record<string, LucideIcon> = {
  accounts: Wallet,
  categories: Shapes,
  tags: Tag,
  transactions: ArrowLeftRight,
  budgets: PieChart,
  debts: CircleDollarSign,
  goals: Target,
  recurring: Repeat,
};

interface ServerGroup {
  key: string;
  items: { id: string; label: string; sublabel?: string; href?: string }[];
}
export function AppPaletteButton() {
  return <CommandPaletteButton labels={paletteLabels(useTranslations("suitePalette"))} />;
}
export function AppPalette() {
  const t = useTranslations();
  const router = useRouter();
  const commands = useMemo<PaletteItem[]>(
    () => [
      ...ACTIONS.map((action) => ({
        key: `cmd-${action.href}`,
        label: t(action.key),
        group: "commands",
        action: "navigate",
        href: action.href,
      })),
      ...SECTIONS.map((section) => ({
        key: `cmd-${section.href}`,
        label: t(section.key),
        group: "commands",
        action: "navigate",
        href: section.href,
      })),
    ],
    [t],
  );
  const load = useCallback(
    async (query: string, signal: AbortSignal): Promise<PaletteSection[]> => {
      const filtered = commands.filter((item) => !query || matchesQuery(item.label, query));
      const sections: PaletteSection[] = filtered.length
        ? [{ key: "commands", label: t("search.groupCommands"), items: filtered }]
        : [];
      if (query.length < 2) return sections;
      const data = await api<{ groups?: ServerGroup[] }>(`/search?q=${encodeURIComponent(query)}`, {
        signal,
      });
      for (const group of data.groups ?? [])
        sections.push({
          key: group.key,
          label: GROUP_LABEL_KEYS[group.key] ? t(GROUP_LABEL_KEYS[group.key]) : group.key,
          items: group.items.map((item) => ({
            key: item.id,
            label: item.label,
            sublabel: item.sublabel,
            group: group.key,
            action: "navigate",
            href: item.href,
          })),
        });
      return sections;
    },
    [commands, t],
  );
  const renderIcon = (item: PaletteItem) => {
    const Icon =
      GROUP_ICONS[item.group] ??
      SECTIONS.find((section) => section.href === item.href)?.icon ??
      LayoutGrid;
    return <Icon className="size-4" aria-hidden />;
  };
  return (
    <CommandPalette
      labels={paletteLabels(useTranslations("suitePalette"))}
      storageKey="finapp:palette-recents"
      load={load}
      activate={(item) => {
        if (item.href) router.push(item.href);
      }}
      renderIcon={renderIcon}
    />
  );
}
