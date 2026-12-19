"use client";

/**
 * FinApp web — what a screen shows while it is loading.
 *
 * A grey block that pulses, and the shapes the app mostly loads: a heading, a grid of cards and a
 * list of rows. They are laid out like the real content, so the page does not jump when the data
 * arrives (the same approach as HomeHub).
 */

import { cn } from "@/lib/utils";

/** Stable keys: the placeholders are anonymous, and an index would be a lint error. */
const KEYS = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"];

/** One pulsing block. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span className={cn("block animate-pulse rounded-field bg-base-200", className)} aria-hidden />
  );
}

/** The screen's title, with the button on the right when the screen has one. */
export function SkeletonHeader({ action = false }: { action?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Skeleton className="h-8 w-40" />
      {action && <Skeleton className="h-8 w-24" />}
    </div>
  );
}

/** A grid of cards: accounts, budgets, debts, categories, tags. */
export function SkeletonCards({ count = 6, columns = 3 }: { count?: number; columns?: 2 | 3 }) {
  return (
    <div
      className={cn(
        "grid gap-3",
        columns === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {KEYS.slice(0, count).map((key) => (
        <div
          key={key}
          className="flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-4"
        >
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/** A list of rows: transactions, recurring rules, upcoming payments. */
export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col divide-y divide-base-300 overflow-hidden rounded-box border border-base-300 bg-base-100">
      {KEYS.slice(0, rows).map((key) => (
        <div key={key} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="size-2.5 rounded-full" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

/** A block of text: a chart, a note, a form. */
export function SkeletonBlock({ className }: { className?: string }) {
  return <Skeleton className={cn("h-32 w-full", className)} />;
}
