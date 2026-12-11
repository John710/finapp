/**
 * FinApp — notification delivery: in-app bell, web-push and shoutrrr.
 * Ported from the former backend services/routes; delivery semantics
 * (read-before-send, stale-subscription cleanup, duplicate suppression)
 * are unchanged.
 */
import { and, desc, eq } from "drizzle-orm";
import pLimit from "p-limit";
import { sendNotification } from "web-push";
import { decrypt } from "../crypto.ts";
import { insertReturning } from "../db/helpers.ts";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";
import { env } from "../env.ts";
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
}) {
  return insertReturning(
    schema.notifications,
    {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      data: (input.data ?? {}) as Record<string, unknown>,
    },
    schema.notifications.id,
  );
}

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
  console.info({ userId, subscriptions: subs.length }, "Sending push notifications");

  let sent = 0;
  let failed = 0;
  const PUSH_TIMEOUT = env.PUSH_SEND_TIMEOUT;
  await Promise.all(
    subs.map((sub) =>
      pushLimit(async () => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
              {
                vapidDetails: {
                  subject: user.subject || "mailto:admin@localhost",
                  publicKey: user.publicKey as string,
                  privateKey: privateKey as string,
                },
              },
            ),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error("Push send timeout")), PUSH_TIMEOUT);
            }),
          ]);
          sent++;
        } catch (err) {
          const e = err as { statusCode?: number; message?: string };
          console.warn(
            { endpoint: sub.endpoint, statusCode: e.statusCode, message: e.message },
            "Push send failed",
          );
          if (e.statusCode === 410 || e.statusCode === 404) {
            try {
              await db
                .delete(schema.pushSubscriptions)
                .where(
                  and(
                    eq(schema.pushSubscriptions.endpoint, sub.endpoint),
                    eq(schema.pushSubscriptions.userId, userId),
                  ),
                );
            } catch (delErr) {
              console.error({ err: delErr }, "Failed to delete stale push subscription");
            }
          }
          failed++;
        } finally {
          if (timer) clearTimeout(timer);
        }
      }),
    ),
  );
  return { sent, failed };
}

export async function notify(
  userId: number,
  {
    type,
    title,
    message,
    data = {},
    channels = [],
  }: {
    type: string;
    title: string;
    message: string;
    data?: NotificationData;
    channels?: string[];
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
      await createNotification({ userId, type, title, message, data });
      result.bell = true;
    }
  } catch (err) {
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
      await sendPushToAll(userId, payload);
      result.push = true;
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
