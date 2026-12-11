/**
 * FinApp — the background jobs (formerly the Fastify cron plugin).
 *
 * `scheduleJobs` is called once from instrumentation.ts. The recurring and
 * debt jobs move here with their domains in stage N3; the two cleanups
 * below are already ported (they are plain deletes).
 */

import { lt } from "drizzle-orm";
import cron from "node-cron";
import { db } from "./db/index.ts";
import { schema } from "./db/schema.ts";

const jobs: ReturnType<typeof cron.schedule>[] = [];

/** A timestamp in the storage format every dialect writes for string-mode columns. */
function storageNow(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

export function scheduleJobs(): void {
  if (jobs.length > 0) return;

  const schedule = (expression: string, task: () => Promise<void>) => {
    let running = false;
    const job = cron.schedule(expression, async () => {
      if (running) {
        console.warn(`Cron job ${expression} is still running, skipping overlap`);
        return;
      }
      running = true;
      try {
        await task();
      } catch (err) {
        console.error(err);
      } finally {
        running = false;
      }
    });
    jobs.push(job);
  };

  // Daily cleanup of expired refresh tokens. The table is legacy (sessions
  // are better-auth's now) and drops with the legacy column drop (stage B6);
  // the delete stays harmless until then.
  schedule("0 3 * * *", async () => {
    await db.delete(schema.refreshTokens).where(lt(schema.refreshTokens.expiresAt, storageNow()));
  });

  // Daily cleanup of old exchange rates (keep last 30 days).
  schedule("30 3 * * *", async () => {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    await db.delete(schema.exchangeRates).where(lt(schema.exchangeRates.updatedAt, cutoff));
  });

  // TODO(N3): recurring transactions, due-date reminders, overdue and debt
  // checks move here with their domain services.
}
