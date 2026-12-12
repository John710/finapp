/**
 * Shared suite fixed-window counters. Full stores reject new identities rather
 * than evicting active counters, so flooding keys cannot reset another limit.
 * All reservations are synchronous; use the returned count across async work.
 */
export class FixedWindowCounter {
  private readonly entries = new Map<string, { count: number; expiresAt: number }>();
  private nextSweepAt = 0;
  private readonly maxEntries: number;
  private readonly sweepIntervalMs: number;
  private readonly clock: () => number;

  constructor(
    options: { maxEntries?: number; sweepIntervalMs?: number; clock?: () => number } = {},
  ) {
    this.maxEntries = options.maxEntries ?? 10_000;
    this.sweepIntervalMs = options.sweepIntervalMs ?? 1_000;
    this.clock = options.clock ?? Date.now;
    if (!Number.isSafeInteger(this.maxEntries) || this.maxEntries < 1)
      throw new RangeError("maxEntries must be a positive safe integer");
    if (!Number.isSafeInteger(this.sweepIntervalMs) || this.sweepIntervalMs < 1)
      throw new RangeError("sweepIntervalMs must be a positive safe integer");
  }

  get size(): number {
    return this.entries.size;
  }

  reserve(key: string, windowMs: number): number {
    if (!Number.isSafeInteger(windowMs) || windowMs < 1)
      throw new RangeError("windowMs must be a positive safe integer");
    const now = this.clock();
    // Bound cleanup frequency under a flood as well as bounding memory.
    if (now >= this.nextSweepAt) {
      for (const [name, entry] of this.entries) {
        if (entry.expiresAt <= now) this.entries.delete(name);
      }
      this.nextSweepAt = now + this.sweepIntervalMs;
    }
    const existing = this.entries.get(key);
    if (existing && existing.expiresAt > now) {
      existing.count = Math.min(existing.count + 1, Number.MAX_SAFE_INTEGER);
      return existing.count;
    }
    // A key can replace its own expired entry even between cleanup passes.
    if (!existing && this.entries.size >= this.maxEntries) return Number.POSITIVE_INFINITY;
    this.entries.set(key, { count: 1, expiresAt: now + windowMs });
    return 1;
  }

  clear(key: string): void {
    this.entries.delete(key);
  }
}
