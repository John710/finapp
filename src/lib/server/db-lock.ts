/**
 * FinApp — database-backed leases serialize short critical sections across
 * requests and processes (the HomeHub lib/db-lock.ts pattern).
 *
 * The notification_state row is the lock: acquiring inserts a row under the
 * resource's key (the unique index admits one holder), the token names the
 * holder, updated_at is its heartbeat, and a row stale for two minutes may be
 * taken over. Timestamps use the storage string format (storageNow) every
 * dialect writes, so lexicographic comparison is chronological.
 */
import { createHash, randomUUID } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { isUniqueViolation } from "../db/helpers.ts";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";

/** The storage timestamp format (as in auth-session storageNow, kept local to avoid a cycle). */
function storageNow(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace("T", " ");
}

/** How long a holder may go silent before its lease is taken over. */
const STALE_MS = 120_000;
/** How long acquiring waits for the current holder before giving up. */
const WAIT_MS = 15_000;

/** A bounded key: arbitrary resource names stay out of the indexed column. */
function stateKey(resource: string): string {
  return resource.length <= 191
    ? resource
    : `sha256:${createHash("sha256").update(resource).digest("hex")}`;
}

export async function acquireDbLock(resource: string): Promise<() => Promise<void>> {
  const key = stateKey(`lock:${resource}`);
  const token = randomUUID();
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    try {
      await db.insert(schema.notificationState).values({
        stateKey: key,
        valueJson: token,
        updatedAt: storageNow(),
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      await db
        .update(schema.notificationState)
        .set({ valueJson: token, updatedAt: storageNow() })
        .where(
          and(
            eq(schema.notificationState.stateKey, key),
            lt(schema.notificationState.updatedAt, storageNow(-STALE_MS)),
          ),
        );
    }
    const [row] = await db
      .select({ token: schema.notificationState.valueJson })
      .from(schema.notificationState)
      .where(eq(schema.notificationState.stateKey, key))
      .limit(1);
    if (row?.token === token) break;
    if (Date.now() >= deadline) throw new Error("Resource is busy; retry the request");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const owned = and(
    eq(schema.notificationState.stateKey, key),
    eq(schema.notificationState.valueJson, token),
  );
  const heartbeat = setInterval(() => {
    void db
      .update(schema.notificationState)
      .set({ updatedAt: storageNow() })
      .where(owned)
      .catch(() => {});
  }, 15_000);
  heartbeat.unref();
  return async () => {
    clearInterval(heartbeat);
    await db.delete(schema.notificationState).where(owned);
  };
}

export async function withDbLock<T>(resource: string, operation: () => Promise<T>): Promise<T> {
  const release = await acquireDbLock(resource);
  try {
    return await operation();
  } finally {
    await release();
  }
}
