"use client";

/**
 * FinApp web — the recurring rules as a calendar.
 *
 * The projection endpoint answers with the occurrences of a window, so the grid asks for exactly
 * the days it draws (a month grid is at most 42 days, well inside the 400-day limit) and re-reads
 * them whenever the month changes. Debt installments arrive in the same list as the subscriptions;
 * they are marked with a violet edge and their own direction, and the window below the grid pays,
 * skips or undoes whichever kind was clicked.
 *
 * Cells are addressed by their `YYYY-MM-DD` key: the arithmetic stays on strings so no timezone can
 * move a chip to the day before.
 */

import { ChevronLeft, ChevronRight, Repeat } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import {
  addDays,
  canEditRow,
  isIncoming,
  isInstallment,
  type Occurrence,
  type OccurrenceStatus,
  type OccurrenceWindow,
  occurrenceKey,
  occurrenceStatus,
  todayValue,
  weekdayOf,
} from "@/components/recurring/types";
import { SkeletonBlock, SkeletonHeader } from "@/components/skeleton";
import { type Translator, useI18n } from "@/i18n/client";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/** How many chips a day shows before it counts the rest. */
const ITEMS_PER_CELL = 3;

/** The violet edge that marks a debt installment, as in the legend. */
const INSTALLMENT_ACCENT = "border-l-[3px] border-violet-500";

const CHIP_CLASS: Record<OccurrenceStatus, string> = {
  paid: "bg-success/15 text-success",
  skipped: "bg-base-200 text-base-content/40 line-through",
  overdue: "bg-error/15 text-error",
  due_today: "bg-warning/20 text-base-content",
  upcoming: "bg-primary/15 text-primary",
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Sunday is 0 … Saturday is 6, the order `Date.getDay()` answers in. */
function firstDayOfWeek(locale: string): number {
  // `weekInfo` is the older name of the same accessor; whichever the browser has will do.
  const info = new Intl.Locale(locale) as unknown as {
    weekInfo?: { firstDay?: number };
    getWeekInfo?: () => { firstDay?: number };
  };
  const week = info.getWeekInfo?.() ?? info.weekInfo;
  // A browser without either answers Monday, the way the Russian base language reads a week.
  return week?.firstDay ? week.firstDay % 7 : 1;
}

/** The two toast keys an action maps to: a rule and a debt installment say it differently. */
const TOAST_KEYS: Record<string, { rule: string; installment: string }> = {
  pay: { rule: "recurring.paid_toast", installment: "debts.installments.paid_toast" },
  skip: { rule: "recurring.skipped_toast", installment: "debts.installments.skipped_toast" },
  unpay: { rule: "recurring.unpaid_toast", installment: "debts.installments.unpaid_toast" },
  unskip: { rule: "recurring.unskipped_toast", installment: "debts.installments.unskipped_toast" },
};

type Action = "pay" | "skip" | "unpay" | "unskip";

/** An undo is the same endpoint as the action it undoes, with DELETE instead of POST. */
const PAIRED: Record<Action, "pay" | "skip"> = {
  pay: "pay",
  skip: "skip",
  unpay: "pay",
  unskip: "skip",
};

/** The button label of an action: both kinds of rows name the four the same way. */
function labelFor(t: Translator, row: Occurrence, kind: Action): string {
  return isInstallment(row) ? t(`debts.installments.${kind}`) : t(`recurring.actions.${kind}`);
}

/** The window's heading: the two kinds of rows are two different things. */
function titleFor(t: Translator, row: Occurrence | null): string {
  if (row === null) return "";
  return isInstallment(row)
    ? t("recurring.calendar.installment")
    : t("recurring.calendar.occurrence");
}

/** The line under the amount: a rule names its account and category, an installment its direction. */
function subtitleFor(t: Translator, row: Occurrence): string {
  if (!isInstallment(row)) {
    return [row.account_name, row.category_name].filter(Boolean).join(" · ");
  }
  return t(
    row.debt_type === "lend" ? "recurring.calendar.debt_lend" : "recurring.calendar.debt_borrow",
  );
}

export default function RecurringCalendarPage() {
  const { t, locale } = useI18n();
  const toast = useToast();

  // The current day and month are decided on the client: while the page is being exported there is
  // no "today", and rendering the build day would disagree with the browser.
  const today = todayValue();
  const first = firstDayOfWeek(locale);

  const [cursor, setCursor] = useState<{ year: number; month: number } | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Occurrence | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const day = todayValue();
    setCursor({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });
  }, []);

  // The grid's own window: the days the cells draw, and nothing else.
  const grid = useMemo(() => {
    if (!cursor) return null;
    const monthFirst = `${pad(cursor.year)}-${pad(cursor.month)}-01`;
    const offset = (weekdayOf(monthFirst) - first + 7) % 7;
    const cellCount = Math.ceil((offset + daysInMonth(cursor.year, cursor.month)) / 7) * 7;
    const start = addDays(monthFirst, -offset);
    return { monthFirst, start, end: addDays(start, cellCount - 1), cellCount };
  }, [cursor, first]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision is the trigger that reloads after an action
  useEffect(() => {
    if (!grid) return;
    let active = true;
    void (async () => {
      setLoading(true);
      try {
        const answer = await api<OccurrenceWindow>(
          `/recurring/occurrences?from=${grid.start}&to=${grid.end}`,
        );
        if (!active) return;
        setOccurrences(answer.occurrences);
        setError(null);
      } catch (err) {
        if (active) setError((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [grid, revision, t]);

  const cells = useMemo(() => {
    if (!grid) return [];
    const grouped = new Map<string, Occurrence[]>();
    for (const row of occurrences) {
      const list = grouped.get(row.date);
      if (list) list.push(row);
      else grouped.set(row.date, [row]);
    }
    const month = grid.monthFirst.slice(0, 7);
    return Array.from({ length: grid.cellCount }, (_, index) => {
      const date = addDays(grid.start, index);
      const items = grouped.get(date) ?? [];
      return {
        date,
        day: Number(date.slice(8, 10)),
        inMonth: date.slice(0, 7) === month,
        visible: items.slice(0, ITEMS_PER_CELL),
        extra: items.length - ITEMS_PER_CELL,
      };
    });
  }, [occurrences, grid]);

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 2024-01-07 is a Sunday, so `first + index` indexes the day names from the week's first day.
    return Array.from({ length: 7 }, (_, index) =>
      formatter.format(new Date(2024, 0, 7 + ((first + index) % 7))),
    );
  }, [locale, first]);

  const monthLabel = cursor
    ? new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
        new Date(cursor.year, cursor.month - 1, 1),
      )
    : "";

  const shift = useCallback((delta: number) => {
    setCursor((previous) => {
      if (!previous) return previous;
      const index = previous.month - 1 + delta;
      return {
        year: previous.year + Math.floor(index / 12),
        month: (((index % 12) + 12) % 12) + 1,
      };
    });
  }, []);

  const goToday = useCallback(() => {
    setCursor({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  }, [today]);

  const act = useCallback(
    async (kind: Action) => {
      const row = selected;
      if (!row || busy) return;
      setBusy(true);
      const target = PAIRED[kind];
      const method = kind === "unpay" || kind === "unskip" ? "DELETE" : "POST";
      const installment = isInstallment(row);
      try {
        if (installment) {
          await api(`/debts/installments/${row.installment_id}/${target}`, { method });
        } else {
          await api(`/recurring/occurrences/${target}`, {
            method,
            body: { rule_id: row.rule_id, date: row.date },
          });
        }
        const keys = TOAST_KEYS[kind];
        toast.success(
          t(installment ? keys.installment : keys.rule, { date: formatDate(row.date, locale) }),
        );
        setSelected(null);
        setRevision((value) => value + 1);
      } catch (err) {
        toast.error((err as { message?: string })?.message ?? t("errors.unexpected"));
      } finally {
        setBusy(false);
      }
    },
    [selected, busy, toast, t, locale],
  );

  const legend: Array<{ key: string; label: string; dot: string }> = [
    {
      key: "upcoming",
      label: t("recurring.calendar.legend_upcoming"),
      dot: "size-2.5 rounded-full bg-primary",
    },
    {
      key: "due",
      label: t("recurring.calendar.legend_due"),
      dot: "size-2.5 rounded-full bg-warning",
    },
    {
      key: "overdue",
      label: t("recurring.calendar.legend_overdue"),
      dot: "size-2.5 rounded-full bg-error",
    },
    {
      key: "paid",
      label: t("recurring.calendar.legend_paid"),
      dot: "size-2.5 rounded-full bg-success",
    },
    {
      key: "skipped",
      label: t("recurring.calendar.legend_skipped"),
      dot: "size-2.5 rounded-full bg-base-300",
    },
    {
      key: "debts",
      label: t("recurring.calendar.legend_debts"),
      dot: "h-2.5 w-1.5 rounded-sm bg-violet-500",
    },
  ];

  const row = selected;
  const editable = row !== null && canEditRow(row);
  const open = row !== null && !row.paid && !row.skipped;
  const modalTitle = titleFor(t, row);

  if (!grid) {
    // The month is only known once the browser has answered, so the grid waits for it.
    return (
      <div className="flex flex-col gap-6">
        <SkeletonHeader />
        <SkeletonBlock className="h-96" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-semibold font-serif text-2xl">{t("nav.calendar")}</h1>
        <Link href="/recurring" className="btn btn-ghost btn-sm">
          <Repeat className="size-4" />
          {t("recurring.title")}
        </Link>
      </div>

      <section className="flex flex-col gap-4 rounded-box border border-base-300 bg-base-100 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label={t("recurring.calendar.prev_month")}
              onClick={() => shift(-1)}
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-40 text-center font-medium font-serif capitalize">
              {monthLabel}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              aria-label={t("recurring.calendar.next_month")}
              onClick={() => shift(1)}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={goToday}>
            {t("recurring.calendar.today")}
          </button>
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="grid grid-cols-7 gap-1">
          {weekdayLabels.map((label) => (
            <span key={label} className="py-1 text-center text-base-content/50 text-xs">
              {label}
            </span>
          ))}
        </div>

        {loading ? (
          <SkeletonBlock className="h-80" />
        ) : (
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell) => (
              <div
                key={cell.date}
                className={cn(
                  "flex min-h-20 flex-col gap-1 rounded-field p-1 lg:min-h-28",
                  cell.inMonth ? "bg-base-200/60" : "bg-base-200/20",
                )}
              >
                <span
                  className={cn(
                    "self-end px-1 text-xs tabular-nums",
                    cell.date === today ? "font-medium text-primary" : "text-base-content/50",
                  )}
                >
                  {cell.day}
                </span>
                {cell.visible.map((occurrence) => (
                  <button
                    key={occurrenceKey(occurrence)}
                    type="button"
                    onClick={() => setSelected(occurrence)}
                    className={cn(
                      "w-full truncate rounded-selector px-1.5 py-1 text-left text-[11px] transition-opacity hover:opacity-80",
                      CHIP_CLASS[occurrenceStatus(occurrence, today)],
                      isInstallment(occurrence) && INSTALLMENT_ACCENT,
                    )}
                  >
                    {isIncoming(occurrence) ? "+" : "−"}
                    {formatMoney(occurrence.amount, occurrence.currency, locale)} {occurrence.name}
                  </button>
                ))}
                {cell.extra > 0 && (
                  <span className="px-1.5 text-base-content/50 text-[11px]">+{cell.extra}</span>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-3 border-base-300 border-t pt-4">
          {legend.map((entry) => (
            <span
              key={entry.key}
              className="flex items-center gap-1.5 text-base-content/60 text-xs"
            >
              <span className={entry.dot} />
              {entry.label}
            </span>
          ))}
        </div>
      </section>

      <Modal open={row !== null} title={modalTitle} onClose={() => setSelected(null)}>
        {row && (
          <div className="flex flex-col gap-3">
            <p className="text-base-content/60 text-sm">
              {row.name} · {formatDate(row.date, locale)}
            </p>
            <p
              className={cn(
                "font-semibold text-2xl tabular-nums",
                isIncoming(row) ? "text-success" : "text-error",
              )}
            >
              {isIncoming(row) ? "+" : "−"}
              {formatMoney(row.amount, row.currency, locale)}
            </p>
            <p className="text-base-content/50 text-xs">{subtitleFor(t, row)}</p>

            {row.paid && (
              <span className="badge badge-success badge-sm">
                {t("recurring.calendar.legend_paid")}
              </span>
            )}
            {row.skipped && (
              <span className="badge badge-ghost badge-sm">
                {t("recurring.calendar.legend_skipped")}
              </span>
            )}

            {editable && open && (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary flex-1"
                  disabled={busy}
                  onClick={() => void act("pay")}
                >
                  {labelFor(t, row, "pay")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost flex-1"
                  disabled={busy}
                  onClick={() => void act("skip")}
                >
                  {labelFor(t, row, "skip")}
                </button>
              </div>
            )}

            {editable && !open && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void act(row.paid ? "unpay" : "unskip")}
              >
                {labelFor(t, row, row.paid ? "unpay" : "unskip")}
              </button>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
