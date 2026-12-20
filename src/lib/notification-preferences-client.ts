/** Adapter for the application's notification catalogue and preferences endpoint. */

import { api } from "@/lib/api";
import {
  NOTIFICATION_GROUPS,
  NOTIFICATION_SOURCES,
  type NotificationPrefs,
} from "@/lib/server/notify-types";

const endpoint = "/users/notification-prefs";

export async function loadNotificationPreferences(signal: AbortSignal) {
  const { prefs } = await api<{ prefs: NotificationPrefs }>(endpoint, { signal });
  return prefs;
}

export async function saveNotificationPreference(type: string, enabled: boolean) {
  await api(endpoint, { method: "PATCH", body: { prefs: { [type]: enabled } } });
}

export const notificationGroups = NOTIFICATION_GROUPS;
export const notificationSources: readonly {
  type: string;
  group: string;
  labelKey: string;
  hintKey: string;
  defaultEnabled?: boolean;
}[] = NOTIFICATION_SOURCES;
