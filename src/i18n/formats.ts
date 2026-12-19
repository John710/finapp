/** Shared date/number format names; domain date precision remains in domain helpers. */
export const formats = {
  dateTime: {
    short: { day: "numeric", month: "short", year: "numeric" },
    long: { day: "numeric", month: "long", year: "numeric" },
    month: { month: "long", year: "numeric" },
    year: { year: "numeric" },
    full: { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" },
  },
  number: {
    integer: { maximumFractionDigits: 0 },
    coordinate: { minimumFractionDigits: 4, maximumFractionDigits: 6 },
  },
} as const;
export function defaultTimeZone(): string {
  return new Intl.DateTimeFormat("en").resolvedOptions().timeZone || "UTC";
}
