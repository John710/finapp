/** FinApp bindings for the shared browser push and notification-target settings. */
import { and, eq } from "drizzle-orm";
import { db, writeBatch } from "@/db";
import { schema } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { withDbLock } from "@/lib/db-lock";
import { t } from "@/lib/i18n-server";
import { profileApi } from "@/lib/profile";
import { ProfileError } from "@/lib/profile-contract";
import { createProfileDeliveryApi } from "@/lib/profile-delivery-api";
import { createDeliveryStore } from "@/lib/profile-delivery-store";
import { rateLimited } from "@/lib/rate-limit";
import { createNotification, sendPushToAll } from "@/lib/server/notify";
import { sendShoutrrr } from "@/lib/server/shoutrrr";
import { assertUrlAllowed } from "@/lib/server/ssrf";
import { getUserLang, storageNow } from "@/lib/session";
import { isUniqueViolation } from "@/lib/sql-errors";

const { users, pushSubscriptions: subscriptions } = schema;
const owned = (userId: number, endpoint: string) =>
  and(eq(subscriptions.userId, userId), eq(subscriptions.endpoint, endpoint));

async function settings(userId: number) {
  const [row] = await db
    .select({
      publicKey: users.vapidPublicKey,
      privateKey: users.vapidPrivateKey,
      subject: users.vapidSubject,
      targets: users.shoutrrrUrl,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row;
}

export const deliveryStore = createDeliveryStore<number>({
  settings,
  async subscribed(userId, endpoint) {
    const [row] = await db
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(owned(userId, endpoint))
      .limit(1);
    return Boolean(row);
  },
  rotate: (userId, keys) =>
    writeBatch([
      db
        .update(users)
        .set({
          vapidPublicKey: keys.publicKey,
          vapidPrivateKey: keys.privateKey,
          vapidSubject: keys.subject,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId)),
      db.delete(subscriptions).where(eq(subscriptions.userId, userId)),
    ]),
  async putSubscription(userId, { endpoint, keys }) {
    const values = { p256Dh: keys.p256dh, auth: keys.auth };
    const [existing] = await db
      .select({ userId: subscriptions.userId })
      .from(subscriptions)
      .where(eq(subscriptions.endpoint, endpoint))
      .limit(1);
    if (existing) {
      if (existing.userId !== userId) throw new ProfileError(409);
      await db.update(subscriptions).set(values).where(owned(userId, endpoint));
      return;
    }

    try {
      await db
        .insert(subscriptions)
        .values({ ...values, endpoint, userId, createdAt: storageNow() });
    } catch (error) {
      // A different owner can race the insert despite the per-owner rotation lock.
      if (isUniqueViolation(error)) throw new ProfileError(409);
      throw error;
    }
  },
  async dropSubscription(userId, endpoint) {
    await db.delete(subscriptions).where(owned(userId, endpoint));
  },
  async setTargets(userId, targets) {
    await db
      .update(users)
      .set({ shoutrrrUrl: targets, updatedAt: new Date() })
      .where(eq(users.id, userId));
  },
  encrypt(value) {
    const encrypted = encrypt(value);
    if (!encrypted) throw new Error("Cannot encrypt delivery settings");
    return encrypted;
  },
  checkEndpoint: assertUrlAllowed,
  locked: (userId, operation) => withDbLock("delivery:" + userId, operation),
  async testBell(userId) {
    const lang = await getUserLang(userId);
    await createNotification({
      userId,
      type: "test",
      title: t("notifications.bell_test", {}, lang),
      message: t("notifications.bell_test_body", {}, lang),
      data: { url: "/" },
    });
  },
  async testPush(userId) {
    const lang = await getUserLang(userId);
    return sendPushToAll(
      userId,
      JSON.stringify({
        title: t("notifications.push_test", {}, lang),
        body: t("notifications.push_test_body", {}, lang),
        tag: "test",
        data: { url: "/" },
      }),
    );
  },
  async testTargets(targets, userId) {
    const lang = await getUserLang(userId);
    await sendShoutrrr(targets, {
      title: "FinApp: " + t("notifications.shoutrrr_test", {}, lang),
      message: t("notifications.shoutrrr_test_body", {}, lang),
    });
  },
});

/** Older browsers omitted publicKey. Use the current key and recheck it under the rotation lock. */
export async function subscribeUsingCurrentKey(
  userId: number,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
) {
  const current = await settings(userId);
  if (!current?.publicKey) throw new ProfileError(409);
  await deliveryStore.subscribe(userId, current.publicKey, subscription);
}

export const profileDeliveryApi = createProfileDeliveryApi<number>({
  profile: profileApi,
  owner: Number,
  ...deliveryStore,
  async testPush(userId) {
    if (rateLimited("send-test:" + userId, 5)) throw new ProfileError(429);
    return deliveryStore.testPush(userId);
  },
  async testShoutrrr(userId) {
    if (rateLimited("send-test-shoutrrr:" + userId, 5)) throw new ProfileError(429);
    await deliveryStore.testShoutrrr(userId);
  },
});
