/**
 * FinApp — notification delivery: in-app bell, web-push and shoutrrr.
 * Ported from the former backend services/routes; delivery semantics
 * (read-before-send, stale-subscription cleanup, duplicate suppression)
 * are unchanged.
 */
import { and, desc, eq } from "drizzle-orm";
import pLimit from "p-limit";
import { isUniqueViolation } from "@/lib/sql-errors";
import { deliverWebPush } from "@/lib/web-push-delivery";
import { insertReturning } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { decrypt } from "../crypto.ts";
import { env } from "../env.ts";
import { guardedFetch } from "./http-fetch.ts";
import { isNotificationEnabled, parseNotificationPrefs } from "./notify-types.ts";
import { sendShoutrrr } from "./shoutrrr.ts";

const pushLimit = pLimit(5);

export interface NotificationData {
  entity_id?: string | number;
  url?: string;
  [key: string]: unknown;
}

export async function createNotification(input: {
  userId: number;
  type: string;
  title: string;
  message: string;
  data?: NotificationData;
  /** While set (and unread), a repeat notification for the same key is refused. */
  activeDedupeKey?: string | null;
}) {
  return insertReturning(
    schema.notifications,
    {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      data: (input.data ?? {}) as Record<string, unknown>,
      activeDedupeKey: input.activeDedupeKey ?? null,
    },
    schema.notifications.id,
  );
}

/**
 * The pre-check half of duplicate suppression, kept for callers that want to skip
 * work early. The atomic guard is the activeDedupeKey claim inside notify() — this
 * read alone races a parallel writer, so new callers pass dedupeKey to notify().
 */
export async function checkDuplicateNotification(input: {
  userId: number;
  type: string;
  entityId: string | number;
  hours?: number;
}): Promise<boolean> {
  const hours = input.hours ?? 24;
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
  const rows = await db
    .select({ data: schema.notifications.data, createdAt: schema.notifications.createdAt })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.userId, input.userId),
        eq(schema.notifications.type, input.type),
        eq(schema.notifications.isRead, false),
      ),
    )
    .orderBy(desc(schema.notifications.createdAt))
    .limit(50);
  return rows.some((row) => {
    const created = new Date(String(row.createdAt).replace(" ", "T"));
    if (created.getTime() <= cutoff.getTime()) return false;
    const data = row.data as NotificationData | null;
    return String(data?.entity_id) === String(input.entityId);
  });
}

export async function sendPushToAll(
  userId: number,
  payload: string,
): Promise<{ sent: number; failed: number }> {
  // Read everything needed from the DB first and give the connection back
  // BEFORE any network I/O — a single push send can take up to PUSH_SEND_TIMEOUT.
  const userRows = await db
    .select({
      publicKey: schema.users.vapidPublicKey,
      privateKey: schema.users.vapidPrivateKey,
      subject: schema.users.vapidSubject,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  const user = userRows[0];
  if (!user?.publicKey || !user?.privateKey) {
    console.warn({ userId }, "sendPushToAll skipped: VAPID keys not configured");
    return { sent: 0, failed: 0 };
  }

  const privateKey = decrypt(user.privateKey);
  const subs = await db
    .select({
      endpoint: schema.pushSubscriptions.endpoint,
      p256dh: schema.pushSubscriptions.p256Dh,
      auth: schema.pushSubscriptions.auth,
    })
    .from(schema.pushSubscriptions)
    .where(eq(schema.pushSubscriptions.userId, userId));
  if (!privateKey) return { sent: 0, failed: subs.length };
  return deliverWebPush({
    subscriptions: subs,
    vapid: {
      subject: user.subject || "mailto:admin@localhost",
      publicKey: user.publicKey,
      privateKey,
    },
    payload,
    post: (endpoint, request) =>
      pushLimit(async () => {
        const response = await guardedFetch(endpoint, {
          method: "POST",
          headers: request.headers,
          body: request.body ? new Uint8Array(request.body) : undefined,
          redirect: "manual",
          signal: AbortSignal.timeout(env.PUSH_SEND_TIMEOUT),
        });
        await response.body?.cancel().catch(() => undefined);
        return response.status;
      }),
    retire: async (sub) => {
      await db
        .delete(schema.pushSubscriptions)
        .where(
          and(
            eq(schema.pushSubscriptions.userId, userId),
            eq(schema.pushSubscriptions.endpoint, sub.endpoint),
            eq(schema.pushSubscriptions.p256Dh, sub.p256dh),
            eq(schema.pushSubscriptions.auth, sub.auth),
          ),
        );
    },
  });
}

export async function notify(
  userId: number,
  {
    type,
    title,
    message,
    data = {},
    channels = [],
    dedupeKey = null,
  }: {
    type: string;
    title: string;
    message: string;
    data?: NotificationData;
    channels?: string[];
    /**
     * Collapses repeats while a matching notification is still unread: the bell
     * insert claims the key atomically (unique index), and a lost claim skips
     * every channel — no check-then-insert race (the HomeHub pattern).
     */
    dedupeKey?: string | null;
  },
): Promise<{ bell: boolean; push: boolean; shoutrrr: boolean }> {
  if (!channels.length) return { bell: false, push: false, shoutrrr: false };
  const result = { bell: false, push: false, shoutrrr: false };

  // The recipient's per-type switches gate every channel (profile settings).
  try {
    const [row] = await db
      .select({ prefs: schema.users.notificationPrefs })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!isNotificationEnabled(parseNotificationPrefs(row?.prefs), type)) {
      return result;
    }
  } catch (err) {
    console.warn(err, "Notification prefs check failed");
  }

  try {
    if (channels.includes("bell")) {
      await createNotification({ userId, type, title, message, data, activeDedupeKey: dedupeKey });
      result.bell = true;
    }
  } catch (err) {
    // A lost dedupe claim: the matching notification is still unread, so this
    // repeat raises nothing on any channel.
    if (dedupeKey && isUniqueViolation(err)) return result;
    console.warn(err, "Bell notification failed");
  }

  try {
    if (channels.includes("push")) {
      const payload = JSON.stringify({
        title,
        body: message,
        tag: `${type}-${data.entity_id || Date.now()}`,
        data: { url: data.url || "/" },
      });
      const delivery = await sendPushToAll(userId, payload);
      result.push = delivery.sent > 0;
    }
  } catch (err) {
    console.warn(err, "Push notification failed");
  }

  try {
    if (channels.includes("shoutrrr")) {
      const rows = await db
        .select({ shoutrrrUrl: schema.users.shoutrrrUrl })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);
      const encryptedShoutrrrUrl = rows[0]?.shoutrrrUrl;
      if (encryptedShoutrrrUrl) {
        await sendShoutrrr(encryptedShoutrrrUrl, { title: `FinApp: ${title}`, message });
        result.shoutrrr = true;
      }
    }
  } catch (err) {
    console.warn(err, "Shoutrrr notification failed");
  }

  return result;
}
