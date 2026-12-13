/** Shared database leases. Storage adapters retain application keys, IDs and UTC encoding. */
import { randomUUID } from "node:crypto";

export class DbLockBusyError extends Error {
  constructor() {
    super("Resource is busy; retry the request");
    this.name = "DbLockBusyError";
  }
}

export function createDbLease(
  adapter: {
    key: (resource: string) => string;
    insert: (key: string, token: string, now: number) => PromiseLike<unknown>;
    reclaim: (key: string, token: string, now: number, staleBefore: number) => PromiseLike<unknown>;
    readToken: (key: string) => Promise<string | undefined>;
    touch: (key: string, token: string, now: number) => PromiseLike<unknown>;
    remove: (key: string, token: string) => PromiseLike<unknown>;
    isUniqueViolation: (error: unknown) => boolean;
  },
  timing: {
    now?: () => number;
    sleep?: (milliseconds: number) => Promise<void>;
    staleMs?: number;
    heartbeatMs?: number;
    pollMs?: number;
  } = {},
) {
  const now = timing.now ?? Date.now;
  const sleep = timing.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  async function acquireDbLock(resource: string, waitMs = 15_000): Promise<() => Promise<void>> {
    const key = adapter.key(resource);
    const token = randomUUID();
    const deadline = now() + waitMs;
    for (;;) {
      try {
        await adapter.insert(key, token, now());
      } catch (error) {
        if (!adapter.isUniqueViolation(error)) throw error;
        const time = now();
        await adapter.reclaim(key, token, time, time - (timing.staleMs ?? 120_000));
      }
      if ((await adapter.readToken(key)) === token) break;
      if (now() >= deadline) throw new DbLockBusyError();
      await sleep(timing.pollMs ?? 20);
    }
    const heartbeat = setInterval(() => {
      void Promise.resolve()
        .then(() => adapter.touch(key, token, now()))
        .catch(() => {});
    }, timing.heartbeatMs ?? 15_000);
    heartbeat.unref();
    return async () => {
      clearInterval(heartbeat);
      await adapter.remove(key, token);
    };
  }
  async function withDbLock<T>(resource: string, operation: () => Promise<T>): Promise<T> {
    const release = await acquireDbLock(resource);
    try {
      return await operation();
    } finally {
      await release();
    }
  }
  return { acquireDbLock, withDbLock };
}
