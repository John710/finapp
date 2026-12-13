/** Application storage binding for the shared database lease state machine. */

import { and, eq, lt } from "drizzle-orm";
import { createDbLease } from "@/lib/db-lease";
import { isUniqueViolation } from "@/lib/sql-errors";
import { stateKey } from "@/lib/state-key";
import { db } from "../db/index.ts";
import { schema } from "../db/schema.ts";

export { DbLockBusyError } from "@/lib/db-lease";

const table = schema.notificationState;
const time = (value: number) => new Date(value).toISOString().slice(0, 19).replace("T", " ");
const owned = (key: string, token: string) =>
  and(eq(table.stateKey, key), eq(table.valueJson, token));
export const { acquireDbLock, withDbLock } = createDbLease({
  key: (resource) => stateKey(`lock:${resource}`),
  isUniqueViolation,
  insert: (key, token, now) =>
    db.insert(table).values({ stateKey: key, valueJson: token, updatedAt: time(now) }),
  reclaim: (key, token, now, staleBefore) =>
    db
      .update(table)
      .set({ valueJson: token, updatedAt: time(now) })
      .where(and(eq(table.stateKey, key), lt(table.updatedAt, time(staleBefore)))),
  async readToken(key) {
    const [row] = await db
      .select({ token: table.valueJson })
      .from(table)
      .where(eq(table.stateKey, key))
      .limit(1);
    return row?.token;
  },
  touch: (key, token, now) =>
    db
      .update(table)
      .set({ updatedAt: time(now) })
      .where(owned(key, token)),
  remove: (key, token) => db.delete(table).where(owned(key, token)),
});
