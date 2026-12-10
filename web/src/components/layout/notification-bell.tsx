"use client";

/**
 * FinApp web — the notification bell.
 *
 * The badge counts the unread notifications (checked once a minute); the list opens under the bell,
 * marks an item read when it is opened and offers "read all". A notification that carries a url
 * leads to the screen it is about.
 */

import { Bell } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Tooltip } from "@/components/tooltip";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useDismissable } from "@/lib/use-dismissable";

interface NotificationItem {
  id: number;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  data?: { url?: string } | null;
}

export function NotificationBell() {
  const t = useT();
  const menu = useDismissable<HTMLDivElement>();
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);

  const loadCount = useCallback(async () => {
    try {
      const data = await api<{ count: number }>("/notifications/unread-count");
      setCount(Number(data?.count ?? 0));
    } catch {
      // The bell stays quiet when the API cannot be reached.
    }
  }, []);

  useEffect(() => {
    void loadCount();
    const timer = window.setInterval(() => void loadCount(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadCount]);

  useEffect(() => {
    if (!menu.open) return;
    void (async () => {
      try {
        const data = await api<{ notifications: NotificationItem[] }>("/notifications?limit=20");
        setItems(Array.isArray(data?.notifications) ? data.notifications : []);
      } catch {
        setItems([]);
      }
    })();
  }, [menu.open]);

  async function open(item: NotificationItem) {
    if (!item.is_read) {
      try {
        await api(`/notifications/${item.id}/read`, { method: "PATCH" });
        setItems((prev) =>
          prev.map((one) => (one.id === item.id ? { ...one, is_read: true } : one)),
        );
        setCount((value) => Math.max(0, value - 1));
      } catch {
        // The next poll shows the truth.
      }
    }
    const url = item.data?.url;
    if (url) {
      menu.close();
      window.location.href = url;
    }
  }

  async function readAll() {
    try {
      await api("/notifications/read-all", { method: "POST" });
      setItems((prev) => prev.map((one) => ({ ...one, is_read: true })));
      setCount(0);
    } catch {
      // Nothing to do; the next poll will retry the count.
    }
  }

  return (
    <div ref={menu.ref} className="relative">
      <Tooltip label={t("notifications.title")}>
        <button
          type="button"
          className="btn btn-ghost btn-circle btn-sm relative"
          aria-label={t("notifications.title")}
          aria-expanded={menu.open}
          onClick={menu.toggle}
        >
          <Bell className="size-4" />
          {count > 0 && (
            <span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-error text-[10px] text-error-content">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </button>
      </Tooltip>

      {menu.open && (
        <div className="absolute right-0 z-30 mt-2 flex w-72 flex-col rounded-box border border-base-300 bg-base-100 p-1.5 shadow-lg">
          <div className="flex items-center justify-between gap-2 border-base-300 border-b px-3 py-2">
            <span className="font-medium text-sm">{t("notifications.title")}</span>
            {count > 0 && (
              <button type="button" className="link text-xs" onClick={() => void readAll()}>
                {t("notifications.mark_all")}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-3 py-3 text-base-content/60 text-sm">{t("notifications.empty")}</p>
          ) : (
            <ul className="flex max-h-80 flex-col overflow-y-auto">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 rounded-field px-3 py-2 text-left transition-colors hover:bg-base-200"
                    onClick={() => void open(item)}
                  >
                    <span className="flex items-center gap-2">
                      {!item.is_read && (
                        <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                    </span>
                    <span className="line-clamp-2 text-base-content/60 text-xs">
                      {item.message}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
