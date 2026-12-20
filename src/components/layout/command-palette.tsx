"use client";
/** One suite search dialog: keyboard, async lifecycle, recents and markup are shared. */
import { ArrowUpRight, Copy, Search } from "lucide-react";
import { usePathname } from "next/navigation";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "@/components/tooltip";
import { useBodyScrollLock, useEscapeLayer, useFocusTrap } from "@/lib/focus-trap";
import { clampSelection, isPaletteShortcut, moveSelection, selectedItem } from "@/lib/palette";
import { OverlayLayerContext, UI_LAYERS, useOverlayLayer } from "@/lib/ui-layers";
export const OPEN_PALETTE_EVENT = "suite:open-palette";
export interface PaletteItem {
  key: string;
  label: string;
  sublabel?: string;
  group: string;
  action: string;
  href?: string;
  copyText?: string;
  widgetType?: string;
  icon?: string;
}
export interface PaletteSection {
  key: string;
  label: string;
  items: PaletteItem[];
}
export interface PaletteLabels {
  title: string;
  open: string;
  openShort: string;
  placeholder: string;
  hint: string;
  empty: string;
  recents: string;
  error: string;
  retry: string;
  close: string;
  resultCount: (count: number) => string;
}
function readRecents(key: string): PaletteItem[] {
  try {
    const values: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(values)) return [];
    return values
      .filter(
        (value) =>
          value &&
          typeof value === "object" &&
          typeof value.key === "string" &&
          typeof value.label === "string",
      )
      .slice(0, 6)
      .map((value) => ({
        ...value,
        action: typeof value.action === "string" ? value.action : "navigate",
        sublabel: value.sublabel ?? value.detail,
      }));
  } catch {
    return [];
  }
}
export function CommandPalette({
  labels,
  storageKey,
  load,
  activate,
  renderIcon,
  legacyOpenEvent,
}: {
  labels: PaletteLabels;
  storageKey: string;
  load: (query: string, signal: AbortSignal) => Promise<PaletteSection[]>;
  activate: (item: PaletteItem) => void | Promise<void>;
  renderIcon?: (item: PaletteItem) => ReactNode;
  legacyOpenEvent?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [sections, setSections] = useState<PaletteSection[]>([]);
  const [recents, setRecents] = useState<PaletteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const alive = useRef(false);
  const listId = useId();
  const pathname = usePathname();
  const scope = useOverlayLayer(open, UI_LAYERS.palette);
  useFocusTrap(box, open, scope.level, scope);
  useBodyScrollLock(open);
  useEscapeLayer(open, () => setOpen(false), scope.level, scope);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    if (legacyOpenEvent) window.addEventListener(legacyOpenEvent, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
      if (legacyOpenEvent) window.removeEventListener(legacyOpenEvent, onOpen);
    };
  }, [legacyOpenEvent]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: route navigation closes the palette
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    setError(false);
    setRecents(readRecents(storageKey));
    input.current?.focus();
  }, [open, storageKey]);
  const trimmed = query.trim().toLowerCase();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the retry counter starts a fresh request.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    setSections([]);
    setIndex(0);
    const timer = window.setTimeout(
      () => {
        void (async () => {
          try {
            const values = await load(trimmed, controller.signal);
            if (!controller.signal.aborted) setSections(values);
          } catch {
            if (!controller.signal.aborted) setError(true);
          } finally {
            if (!controller.signal.aborted) setLoading(false);
          }
        })();
      },
      trimmed ? 200 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, trimmed, load, retry]);
  const displayed = useMemo(
    () => [
      ...(!trimmed && recents.length
        ? [{ key: "recents", label: labels.recents, items: recents }]
        : []),
      ...sections,
    ],
    [trimmed, recents, sections, labels.recents],
  );
  const flat = useMemo(() => displayed.flatMap((group) => group.items), [displayed]);
  const selected = selectedItem(flat, clampSelection(index, flat.length));
  async function pick(item: PaletteItem) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(false);
    try {
      if (item.href && !/^https?:$/.test(new URL(item.href, window.location.href).protocol))
        throw new Error("Unsupported navigation");
      await activate(item);
      if (!alive.current) return;
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify(
            [item, ...readRecents(storageKey).filter((one) => one.key !== item.key)].slice(0, 6),
          ),
        );
      } catch {
        /* Optional device history. */
      }
      setOpen(false);
    } catch {
      if (alive.current) setError(true);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  function onKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setIndex((value) => moveSelection(value, event.key === "ArrowDown" ? 1 : -1, flat.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (selected) void pick(selected);
    }
  }
  function highlight(label: string) {
    const at = trimmed ? label.toLowerCase().indexOf(trimmed) : -1;
    return at < 0 ? (
      label
    ) : (
      <>
        {label.slice(0, at)}
        <mark className="rounded-sm bg-primary/25 text-inherit">
          {label.slice(at, at + trimmed.length)}
        </mark>
        {label.slice(at + trimmed.length)}
      </>
    );
  }
  if (!open) return null;
  return createPortal(
    <OverlayLayerContext.Provider value={scope}>
      <div
        style={{ zIndex: scope.level }}
        className="fixed inset-0 flex items-start justify-center bg-black/40 p-4 pt-[10vh]"
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={labels.close}
          className="absolute inset-0 cursor-default"
          onClick={() => setOpen(false)}
        />
        <div
          ref={box}
          role="dialog"
          aria-modal="true"
          aria-label={labels.title}
          className="card card-border relative w-full max-w-lg gap-0 bg-base-100 p-0 shadow-xl"
        >
          <div className="flex items-center gap-3 border-base-300 border-b px-4 py-3">
            {loading || pending ? (
              <span className="loading loading-spinner loading-xs shrink-0" aria-hidden />
            ) : (
              <Search className="size-4 shrink-0 text-base-content/60" aria-hidden />
            )}
            <input
              ref={input}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKey}
              placeholder={labels.placeholder}
              aria-label={labels.placeholder}
              aria-controls={listId}
              autoComplete="off"
              className="w-full bg-transparent outline-none"
            />
          </div>
          <p role="status" aria-live="polite" className="sr-only">
            {loading ? "" : labels.resultCount(flat.length)}
          </p>
          <div id={listId} className="max-h-[60vh] overflow-y-auto p-2">
            {error && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 px-3 py-3 text-error text-sm"
              >
                <span>{labels.error}</span>
                <button
                  type="button"
                  disabled={pending}
                  className="btn btn-ghost btn-xs"
                  onClick={() => setRetry((value) => value + 1)}
                >
                  {labels.retry}
                </button>
              </div>
            )}
            {!loading && !error && !flat.length && (
              <p className="px-3 py-6 text-center text-base-content/60 text-sm">{labels.empty}</p>
            )}
            {!trimmed && (
              <p className="px-3 pt-2 pb-1 text-base-content/60 text-xs">{labels.hint}</p>
            )}
            {displayed.map((section) => (
              <section key={section.key} className="flex flex-col">
                <h2 className="px-3 pt-2 pb-1 font-medium text-[10px] text-base-content/45 uppercase tracking-wide">
                  {section.label}
                </h2>
                <ul className="flex flex-col">
                  {section.items.map((item) => (
                    <li key={item.key}>
                      <button
                        type="button"
                        disabled={pending}
                        onMouseEnter={() => setIndex(flat.findIndex((one) => one.key === item.key))}
                        onClick={() => void pick(item)}
                        className={`flex w-full items-center gap-2.5 rounded-field px-3 py-2 text-left disabled:opacity-60 ${selected?.key === item.key ? "bg-base-200" : ""}`}
                      >
                        <span className="shrink-0 text-base-content/50">
                          {renderIcon?.(item) ?? <Search className="size-4" aria-hidden />}
                        </span>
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
                        {item.action === "external" && (
                          <ArrowUpRight
                            className="size-3.5 shrink-0 text-base-content/35"
                            aria-hidden
                          />
                        )}
                        {item.action === "copy" && (
                          <Copy className="size-3.5 shrink-0 text-base-content/35" aria-hidden />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </div>
    </OverlayLayerContext.Provider>,
    document.body,
  );
}
export function CommandPaletteButton({ labels }: { labels: PaletteLabels }) {
  const [hint, setHint] = useState("Ctrl K");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setHint("⌘K");
  }, []);
  return (
    <Tooltip label={labels.open}>
      <button
        type="button"
        className="btn btn-ghost btn-sm gap-2"
        aria-label={labels.open}
        onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT))}
      >
        <Search className="size-4" aria-hidden />
        <span className="hidden sm:inline">{labels.openShort}</span>
        <kbd className="hidden font-sans text-base-content/50 text-xs md:inline">{hint}</kbd>
      </button>
    </Tooltip>
  );
}

export function paletteLabels(
  t: (key: keyof PaletteLabels, values?: Record<string, string | number>) => string,
): PaletteLabels {
  return {
    title: t("title"),
    open: t("open"),
    openShort: t("openShort"),
    placeholder: t("placeholder"),
    hint: t("hint"),
    empty: t("empty"),
    recents: t("recents"),
    error: t("error"),
    retry: t("retry"),
    close: t("close"),
    resultCount: (count) => t("resultCount", { count }),
  };
}
