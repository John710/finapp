/**
 * FinApp backend — the savings-goal projection math (ADR 0003).
 *
 * A projection is an estimate, computed never stored: the average monthly movement of the last
 * three months extrapolated to the target, answered as "reached around <date>", or "not at the
 * current pace" (`projectedDate: null`) when the pace is zero or negative. Dates are calendar-day
 * strings (YYYY-MM-DD) all the way through, as everywhere in the ledger, so the math works on
 * year/month parts and never on local Date objects with their timezones.
 */

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function daysInMonth(year: number, month: number): number {
  // month is 1-12; day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The absolute month number of a YYYY-MM-DD string (for month differences). */
export function monthIndex(dateStr: string): number {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  return year * 12 + (month - 1);
}

/** The `YYYY-MM` key of a YYYY-MM-DD string. */
export function monthKeyOf(dateStr: string): string {
  return dateStr.slice(0, 7);
}

/** Add whole months to a YYYY-MM-DD date, clamping the day to the target month. */
export function addMonths(dateStr: string, months: number): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const absolute = year * 12 + (month - 1) + months;
  const newYear = Math.floor(absolute / 12);
  const newMonth = (absolute % 12) + 1;
  const newDay = Math.min(day, daysInMonth(newYear, newMonth));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${newYear}-${pad(newMonth)}-${pad(newDay)}`;
}

/** The average monthly movement over the last `months` entries (0 when there is no data). */
export function monthlyPace(movements: number[] | null | undefined, months = 3): number {
  if (!movements || movements.length === 0) return 0;
  const recent = movements.slice(-months);
  const sum = recent.reduce((acc, value) => acc + value, 0);
  return sum / recent.length;
}

/**
 * Project one goal. `movements` are the monthly amount changes (oldest first, in the goal
 * currency); `today` and `targetDate` are YYYY-MM-DD strings.
 * Returns the pace, the projected reach date (today when already reached, null when the pace
 * cannot get there), what is still left, and the monthly amount still needed for the deadline.
 */
export interface GoalProjection {
  pace: number;
  projectedDate: string | null;
  monthlyNeeded: number | null;
  remaining: number;
  reached: boolean;
}

export function projectGoal({
  current,
  target,
  movements,
  targetDate = null,
  today,
}: {
  current: number;
  target: number;
  movements: number[];
  targetDate?: string | null;
  today: string;
}): GoalProjection {
  const pace = monthlyPace(movements);
  const remaining = round2(target - current);
  const reached = target > 0 && current >= target;

  let projectedDate = null;
  if (reached) {
    projectedDate = today;
  } else if (pace > 0 && remaining > 0) {
    projectedDate = addMonths(today, Math.ceil(remaining / pace));
  }

  let monthlyNeeded = null;
  if (remaining <= 0) {
    monthlyNeeded = 0;
  } else if (targetDate) {
    const monthsLeft = Math.max(1, monthIndex(targetDate) - monthIndex(today));
    monthlyNeeded = round2(remaining / monthsLeft);
  }

  return {
    pace: round2(pace),
    projectedDate,
    monthlyNeeded,
    remaining,
    reached,
  };
}
