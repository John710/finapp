/**
 * FinApp — server startup wiring (Next.js instrumentation).
 *
 * Runs once when the server starts (Node runtime only): registers the
 * background cron jobs. Route handlers and pages import their own modules;
 * nothing here may run at build time or in the edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { scheduleJobs } = await import("./src/lib/cron.ts");
  scheduleJobs();
}
