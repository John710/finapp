"use client";
/** One suite notification disclosure. Application adapters normalize feed data and transport. */
import { Bell, Cake, UserRound } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import type { ShellLabels } from "@/lib/shell-types";
import { useDismissable } from "@/lib/use-dismissable";
export interface NotificationItem {
  id: string | number;
  title: string;
  body?: string | null;
  href?: string | null;
  read: boolean;
  when?: string;
  icon?: ReactNode;
}
export interface BirthdayItem {
  key: string;
  href: string;
  name: string;
  treeTitle: string;
  dayLabel: string;
  turnsLabel: string;
  photoUrl: string | null;
}
export interface NotificationFeed {
  items: NotificationItem[];
  unread: number;
  birthdays?: BirthdayItem[];
}
export function NotificationBell({
  labels,
  load,
  markRead,
  navigate,
}: {
  labels: ShellLabels;
  load: (signal: AbortSignal) => Promise<NotificationFeed>;
  markRead: (id: string | number | null) => Promise<void>;
  navigate: (href: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useDismissable(() => trigger.current?.focus());
  const id = useId();
  const [feed, setFeed] = useState<NotificationFeed>({ items: [], unread: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const request = useRef<AbortController | null>(null);
  const alive = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    try {
      const result = await load(controller.signal);
      if (!controller.signal.aborted && alive.current)
        setFeed({ ...result, unread: Math.max(0, result.unread) });
    } catch {
      if (!controller.signal.aborted && alive.current) setError(true);
    } finally {
      if (!controller.signal.aborted && alive.current) setLoading(false);
    }
  }, [load]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60_000);
    return () => {
      alive.current = false;
      request.current?.abort();
      window.clearInterval(timer);
    };
  }, [refresh]);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (menu.open && !wasOpen.current) void refresh();
    wasOpen.current = menu.open;
  }, [menu.open, refresh]);
  async function mark(item: NotificationItem | null) {
    if (busy.current) return;
    busy.current = true;
    request.current?.abort();
    setLoading(false);
    setPending(true);
    setError(false);
    try {
      if (!item?.read) {
        await markRead(item?.id ?? null);
        if (alive.current)
          setFeed((current) => ({
            ...current,
            unread: item ? Math.max(0, current.unread - 1) : 0,
            items: current.items.map((row) =>
              !item || row.id === item.id ? { ...row, read: true } : row,
            ),
          }));
      }
      if (
        alive.current &&
        item?.href &&
        /^https?:$/.test(new URL(item.href, window.location.href).protocol)
      ) {
        menu.close();
        navigate(item.href);
      }
    } catch {
      if (alive.current) setError(true);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  const birthdays = feed.birthdays ?? [];
  const count = feed.unread + birthdays.length;
  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={labels.notifications}>
        <button
          ref={trigger}
          type="button"
          className="btn btn-ghost btn-sm btn-circle relative"
          aria-label={labels.notifications}
          aria-expanded={menu.open}
          aria-controls={menu.open ? id : undefined}
          onClick={menu.toggle}
        >
          <Bell className="size-4" aria-hidden />
          {count > 0 && (
            <span className="bg-error text-error-content absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full text-[10px]">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </button>
      </Tooltip>
      {menu.open && (
        <section
          id={id}
          aria-label={labels.notifications}
          className="card card-border bg-base-100 absolute right-0 z-30 mt-2 flex w-80 max-w-[calc(100vw-2rem)] flex-col p-1.5 shadow-lg"
        >
          <div className="border-base-300 flex items-center justify-between gap-2 border-b px-3 py-2">
            <h2 className="text-sm font-medium">{labels.notifications}</h2>
            {feed.unread > 0 && (
              <button
                type="button"
                disabled={pending}
                className="btn btn-ghost btn-xs"
                onClick={() => void mark(null)}
              >
                {labels.readAll}
              </button>
            )}
          </div>
          {loading && (
            <p
              role="status"
              className="text-base-content/60 flex items-center gap-2 px-3 py-2 text-sm"
            >
              <span className="loading loading-spinner loading-xs" aria-hidden />
              {labels.loading}
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="text-error flex items-center justify-between gap-2 px-3 py-2 text-sm"
            >
              <span>{labels.error}</span>
              <button
                type="button"
                disabled={pending}
                className="btn btn-ghost btn-xs"
                onClick={() => void refresh()}
              >
                {labels.retry}
              </button>
            </div>
          )}
          <div className="max-h-80 overflow-y-auto">
            {!loading && !error && !feed.items.length && !birthdays.length && (
              <p className="text-base-content/60 px-3 py-3 text-sm">{labels.emptyNotifications}</p>
            )}
            {feed.items.length > 0 && (
              <ul className="flex flex-col">
                {feed.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={pending}
                      className="rounded-field hover:bg-base-200 flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors disabled:opacity-60"
                      onClick={() => void mark(item)}
                    >
                      <span className="flex w-full items-center gap-2">
                        <span className="text-base-content/50 shrink-0">
                          {item.icon ?? <Bell className="size-4" aria-hidden />}
                        </span>
                        {!item.read && (
                          <span className="bg-primary size-2 shrink-0 rounded-full" aria-hidden />
                        )}
                        <span
                          className={`min-w-0 flex-1 truncate text-sm ${item.read ? "font-normal" : "font-medium"}`}
                        >
                          {item.title}
                        </span>
                      </span>
                      {item.body && (
                        <span className="text-base-content/60 line-clamp-2 text-xs">
                          {item.body}
                        </span>
                      )}
                      {item.when && (
                        <time className="text-base-content/50 text-xs">{item.when}</time>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {birthdays.length > 0 && (
              <section className="border-base-300 border-t pt-2">
                <h3 className="flex items-center gap-2 px-3 pb-1 text-sm font-medium">
                  <Cake className="size-4" aria-hidden />
                  {labels.birthdays}
                </h3>
                <ul>
                  {birthdays.map((item) => (
                    <li key={item.key}>
                      <a
                        href={item.href}
                        onClick={() => menu.close()}
                        className="rounded-field hover:bg-base-200 flex items-center gap-3 px-3 py-2"
                      >
                        <span className="bg-base-200 text-base-content/40 flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full">
                          {item.photoUrl ? (
                            // biome-ignore lint/performance/noImgElement: same-origin dynamically sized person portrait
                            <img
                              src={item.photoUrl}
                              alt={item.name}
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          ) : (
                            <UserRound className="size-5" aria-hidden />
                          )}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-sm font-medium">{item.name}</span>
                          <span className="text-base-content/60 text-xs">
                            {item.dayLabel} · {item.turnsLabel} · {item.treeTitle}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
