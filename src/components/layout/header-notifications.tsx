"use client";
import { useRouter } from "next/navigation";
/** FinApp notification payload and API transport. Numeric identifiers stay numeric. */
import { useCallback } from "react";
import { NotificationBell, type NotificationFeed } from "@/components/layout/notification-bell";
import { useI18n } from "@/i18n/client";
import { api } from "@/lib/api";
import { shellLabels } from "@/lib/shell-types";

interface Item {
  id: number;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  data?: { url?: string } | null;
}
export function HeaderNotifications() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const load = useCallback(
    async (signal: AbortSignal): Promise<NotificationFeed> => {
      const data = await api<{ notifications: Item[]; unread_count: number }>(
        "/notifications?limit=20",
        { signal },
      );
      const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
      return {
        unread: data.unread_count,
        items: data.notifications.map((item) => ({
          id: item.id,
          title: item.title,
          body: item.message,
          href: item.data?.url,
          read: item.is_read,
          when: format.format(new Date(item.created_at)),
        })),
      };
    },
    [locale],
  );
  const markRead = useCallback(async (id: string | number | null) => {
    await api(id === null ? "/notifications/read-all" : `/notifications/${id}/read`, {
      method: id === null ? "POST" : "PATCH",
    });
  }, []);
  return (
    <NotificationBell
      labels={shellLabels((key) => t(`shell.${key}`))}
      load={load}
      markRead={markRead}
      navigate={(href) => router.push(href)}
    />
  );
}
