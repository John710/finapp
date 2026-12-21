import Decimal from "decimal.js";

interface DailyChange {
  date: string;
  change: Decimal;
}

function daysInMonth(month: string) {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

function cumulativeChanges(month: string, changes: Map<number, Decimal> | undefined) {
  let running = new Decimal(0);
  return Array.from({ length: daysInMonth(month) }, (_, index) => {
    running = running.plus(changes?.get(index + 1) ?? 0);
    return running;
  });
}

/** Linear interpolation at the fractional rank in an ordered sample. */
function quantile(values: Decimal[], fraction: number): Decimal | null {
  if (values.length === 0) return null;
  const rank = (values.length - 1) * fraction;
  const lower = values[Math.floor(rank)];
  const upper = values[Math.ceil(rank)];
  return lower.plus(upper.minus(lower).times(rank % 1));
}

/** Compare cumulative changes by day of month, without padding shorter months with extra days. */
export function compareDailyChanges(rows: DailyChange[], asOf: string) {
  const month = asOf.slice(0, 7);
  const today = Number(asOf.slice(8, 10));
  const changes = new Map<string, Map<number, Decimal>>();
  for (const { date, change } of rows) {
    if (date > asOf) continue;
    const key = date.slice(0, 7);
    const day = Number(date.slice(8, 10));
    const byDay = changes.get(key) ?? new Map<number, Decimal>();
    byDay.set(day, (byDay.get(day) ?? new Decimal(0)).plus(change));
    changes.set(key, byDay);
  }
  const historical = [...changes]
    .filter(([key]) => key < month)
    .map(([key, amounts]) => cumulativeChanges(key, amounts));
  const current = cumulativeChanges(month, changes.get(month));
  const days = current.map((value, index) => {
    const ordered = historical
      .flatMap((values) => (index < values.length ? [values[index]] : []))
      .sort((a, b) => a.comparedTo(b));
    return {
      day: index + 1,
      current: index < today ? value : null,
      median: quantile(ordered, 0.5),
      lower: ordered.length >= 2 ? quantile(ordered, 0.25) : null,
      upper: ordered.length >= 2 ? quantile(ordered, 0.75) : null,
    };
  });
  return { days, monthsUsed: historical.length };
}
