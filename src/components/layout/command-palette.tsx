"use client";

/**
 * FinApp web — the search (Ctrl/Cmd+K), shaped as in HomeHub: a magnifier in
 * the top bar, and a window that finds a screen by its name and anything in
 * the ledger by its text. Arrows move, Enter opens, Escape closes; with an
 * empty query it offers the recent picks and the built-in commands, typing
 * asks /api/v1/search (accounts, categories, tags, transactions, budgets,
 * debts, goals and recurring rules) and groups what comes back.
 */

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
import { useRouter } from "next/navigation";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useBodyScrollLock, useEscapeLayer, useFocusTrap } from "@/lib/focus-trap";
import { useT } from "@/lib/i18n";
import { clampSelection, isPaletteShortcut, moveSelection, selectedItem } from "@/lib/palette";
import { matchesQuery } from "@/lib/search";
import { OverlayLayerContext, UI_LAYERS, useOverlayLayer } from "@/lib/ui-layers";

/** Quick actions, above the sections in the results. */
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

const RECENTS_KEY = "finapp:palette-recents";

type PaletteAction = "navigate";

interface PaletteItem {
  key: string;
  label: string;
  sublabel?: string;
  group: string;
  action: PaletteAction;
  href?: string;
  icon?: LucideIcon;
}

interface PaletteSection {
  key: string;
  label: string;
  items: PaletteItem[];
}

interface ServerItem {
  id: string;
  label: string;
  sublabel?: string;
  action: string;
  href?: string;
}

interface ServerGroup {
  key: string;
  items: ServerItem[];
}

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

function loadRecents(): PaletteItem[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as PaletteItem[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function CommandPalette() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [serverGroups, setServerGroups] = useState<ServerGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [recents, setRecents] = useState<PaletteItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(open);
  const scope = useOverlayLayer(open, UI_LAYERS.palette);
  useFocusTrap(boxRef, open, scope.level, scope);
  useEscapeLayer(open, () => setOpen(false), scope.level, scope);
  const requestRef = useRef(0);

  // The shortcut works on every page (KeyK by physical position, so it also
  // fires from a Cyrillic layout where the letter arrives as «л»).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (isPaletteShortcut(event)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      setServerGroups([]);
      setRecents(loadRecents());
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const trimmed = query.trim().toLowerCase();

  // Live search: debounced, and only the latest answer lands.
  useEffect(() => {
    if (!open || trimmed.length < 2) {
      setServerGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const requestId = ++requestRef.current;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const data = await api<{ groups?: ServerGroup[] }>(
            `/search?q=${encodeURIComponent(trimmed)}`,
          );
          if (requestRef.current === requestId) setServerGroups(data.groups ?? []);
        } catch {
          if (requestRef.current === requestId) setServerGroups([]);
        } finally {
          if (requestRef.current === requestId) setLoading(false);
        }
      })();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [open, trimmed]);

  const localCommands = useMemo<PaletteItem[]>(
    () => [
      ...ACTIONS.map((action) => ({
        key: `cmd-${action.href}`,
        label: t(action.key),
        group: "commands",
        action: "navigate" as const,
        href: action.href,
      })),
      ...SECTIONS.map((section) => ({
        key: `cmd-${section.href}`,
        label: t(section.key),
        group: "commands",
        action: "navigate" as const,
        href: section.href,
        icon: section.icon,
      })),
    ],
    [t],
  );

  const sections = useMemo<PaletteSection[]>(() => {
    const groupLabel = (key: string) => (GROUP_LABEL_KEYS[key] ? t(GROUP_LABEL_KEYS[key]) : key);
    if (trimmed === "") {
      const out: PaletteSection[] = [];
      if (recents.length > 0) {
        out.push({ key: "recents", label: groupLabel("recents"), items: recents });
      }
      out.push({ key: "commands", label: groupLabel("commands"), items: localCommands });
      return out;
    }
    const out: PaletteSection[] = [];
    const commands = localCommands.filter((item) => matchesQuery(item.label, trimmed));
    if (commands.length > 0) {
      out.push({ key: "commands", label: groupLabel("commands"), items: commands });
    }
    for (const group of serverGroups) {
      out.push({
        key: group.key,
        label: groupLabel(group.key),
        items: group.items.map((item) => ({
          key: item.id,
          label: item.label,
          sublabel: item.sublabel,
          group: group.key,
          action: "navigate" as const,
          href: item.href,
          icon: GROUP_ICONS[group.key],
        })),
      });
    }
    return out;
  }, [trimmed, recents, localCommands, serverGroups, t]);

  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const selected = selectedItem(flat, clampSelection(index, flat.length));
  const nothingFound = trimmed.length >= 2 && !loading && flat.length === 0;

  function remember(item: PaletteItem) {
    try {
      const next = [item, ...loadRecents().filter((one) => one.key !== item.key)].slice(0, 6);
      window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch {
      // Private mode and friends: recents are a nicety, never a blocker.
    }
  }

  function activate(item: PaletteItem) {
    remember(item);
    setOpen(false);
    if (item.href) router.push(item.href);
  }

  function onFieldKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIndex((value) => moveSelection(value, 1, flat.length));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIndex((value) => moveSelection(value, -1, flat.length));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = selectedItem(flat, clampSelection(index, flat.length));
      if (item) activate(item);
    }
  }

  /** The label with the matched query highlighted (first occurrence). */
  function highlight(label: string): ReactNode {
    if (!trimmed) return label;
    const at = label.toLowerCase().indexOf(trimmed);
    if (at === -1) return label;
    return (
      <>
        {label.slice(0, at)}
        <mark className="rounded-sm bg-primary/25 text-inherit">
          {label.slice(at, at + trimmed.length)}
        </mark>
        {label.slice(at + trimmed.length)}
      </>
    );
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

      {open &&
        createPortal(
          <OverlayLayerContext.Provider value={scope}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the backdrop closes the window */}
            <div
              style={{ zIndex: scope.level }}
              className="fixed inset-0 flex items-start justify-center bg-black/40 p-4 pt-[10vh]"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setOpen(false);
              }}
            >
              <div
                ref={boxRef}
                role="dialog"
                aria-modal="true"
                aria-label={t("common.search")}
                className="card card-border relative w-full max-w-lg gap-0 bg-base-100 p-0 shadow-xl"
              >
                <div className="flex items-center gap-3 border-base-300 border-b px-4 py-3">
                  {loading ? (
                    <span
                      className="loading loading-spinner loading-xs shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <Search className="size-4 shrink-0 text-base-content/60" aria-hidden="true" />
                  )}
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setIndex(0);
                    }}
                    onKeyDown={onFieldKey}
                    placeholder={t("command_palette.placeholder")}
                    aria-label={t("command_palette.placeholder")}
                    autoComplete="off"
                    className="w-full bg-transparent outline-none"
                  />
                </div>

                <div className="max-h-[60vh] overflow-y-auto p-2">
                  {nothingFound && (
                    <p className="px-3 py-6 text-center text-base-content/60 text-sm">
                      {t("common.empty")}
                    </p>
                  )}

                  {trimmed === "" && (
                    <p className="px-3 pt-2 pb-1 text-base-content/60 text-xs">
                      {t("search.hint")}
                    </p>
                  )}

                  {sections.map((section) => (
                    <div key={section.key} className="flex flex-col">
                      <p className="px-3 pt-2 pb-1 font-medium text-[10px] text-base-content/45 uppercase tracking-wide">
                        {section.label}
                      </p>
                      <ul className="flex flex-col">
                        {section.items.map((item) => {
                          const flatIndex = flat.findIndex((one) => one.key === item.key);
                          const isSelected = selected?.key === item.key;
                          const Icon = item.icon;
                          return (
                            <li key={item.key}>
                              <button
                                type="button"
                                onMouseEnter={() => setIndex(flatIndex)}
                                onClick={() => activate(item)}
                                className={`flex w-full items-center gap-2.5 rounded-field px-3 py-2 text-left ${
                                  isSelected ? "bg-base-200" : ""
                                }`}
                              >
                                {Icon && (
                                  <span className="shrink-0 text-base-content/50">
                                    <Icon className="size-4" />
                                  </span>
                                )}
                                <span className="flex min-w-0 flex-1 flex-col">
                                  <span className="truncate font-medium text-sm">
                                    {highlight(item.label)}
                                  </span>
                                  {item.sublabel && (
                                    <span className="truncate text-base-content/50 text-xs">
                                      {item.sublabel}
                                    </span>
                                  )}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </OverlayLayerContext.Provider>,
          document.body,
        )}
    </>
  );
}
