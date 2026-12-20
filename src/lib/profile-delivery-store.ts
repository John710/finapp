/** Shared owner-scoped delivery operations. The database and sender are application bindings. */
import { splitShoutrrrTargets } from "@/lib/notification-targets";
import { ProfileError } from "@/lib/profile-contract";

type Settings = {
  publicKey: string | null;
  privateKey: string | null;
  subject: string | null;
  targets: string | null;
};
type Keys = { p256dh: string; auth: string };
type Subscription = { endpoint: string; keys: Keys };

export function createDeliveryStore<Id>(adapter: {
  settings(id: Id): Promise<Settings | undefined>;
  subscribed(id: Id, endpoint: string): Promise<boolean>;
  rotate(id: Id, settings: Omit<Settings, "targets">): Promise<void>;
  putSubscription(id: Id, subscription: Subscription): Promise<void>;
  dropSubscription(id: Id, endpoint: string): Promise<void>;
  setTargets(id: Id, encrypted: string | null): Promise<void>;
  encrypt(value: string): string;
  checkEndpoint(value: string): Promise<void>;
  locked<T>(id: Id, operation: () => Promise<T>): Promise<T>;
  testBell(id: Id): Promise<void>;
  testPush(id: Id): Promise<{ sent: number; failed: number }>;
  testTargets(value: string, id: Id): Promise<void>;
}) {
  return {
    async state(id: Id, endpoint: string | null) {
      const settings = await adapter.settings(id);
      const publicKey = settings?.publicKey ?? null;
      return {
        publicKey,
        subjectEmail: settings?.subject?.replace(/^mailto:/i, "") || null,
        shoutrrrConfigured: Boolean(settings?.targets),
        subscribed: Boolean(publicKey && endpoint && (await adapter.subscribed(id, endpoint))),
      };
    },
    async setVapid(
      id: Id,
      keys: { publicKey: string; privateKey: string; subject: string } | null,
    ) {
      const settings = {
        publicKey: keys?.publicKey ?? null,
        privateKey: keys ? adapter.encrypt(keys.privateKey) : null,
        subject: keys?.subject ?? null,
      };
      await adapter.locked(id, () => adapter.rotate(id, settings));
    },
    async subscribe(id: Id, publicKey: string, subscription: Subscription) {
      try {
        await adapter.checkEndpoint(subscription.endpoint);
      } catch {
        throw new ProfileError(400);
      }
      await adapter.locked(id, async () => {
        const settings = await adapter.settings(id);
        if (!settings || settings.publicKey !== publicKey || !settings.privateKey) {
          throw new ProfileError(409);
        }
        await adapter.putSubscription(id, subscription);
      });
    },
    unsubscribe: adapter.dropSubscription,
    async saveShoutrrr(id: Id, value: string | null) {
      const targets = value === null ? null : splitShoutrrrTargets(value);
      if (
        targets &&
        (!targets.length ||
          targets.some((url) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) || !URL.canParse(url)))
      ) {
        throw new ProfileError(400);
      }
      await adapter.setTargets(id, targets ? adapter.encrypt(targets.join("\n")) : null);
    },
    testBell: adapter.testBell,
    async testPush(id: Id) {
      const settings = await adapter.settings(id);
      if (!settings?.publicKey || !settings.privateKey) throw new ProfileError(503);
      return adapter.testPush(id);
    },
    async testShoutrrr(id: Id) {
      const settings = await adapter.settings(id);
      if (!settings?.targets) throw new ProfileError(503);
      try {
        await adapter.testTargets(settings.targets, id);
      } catch {
        throw new ProfileError(502);
      }
    },
  };
}
