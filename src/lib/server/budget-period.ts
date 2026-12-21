export function budgetDateText(date: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Calendar periods in the server's local time, with an exclusive end date. */
export function budgetPeriodBounds(
  period: string,
  now = new Date(),
): { start: string; end: string } {
  const year = now.getFullYear();
  const month = now.getMonth();
  if (period === "week") {
    const monday = now.getDate() - ((now.getDay() + 6) % 7);
    return {
      start: budgetDateText(new Date(year, month, monday)),
      end: budgetDateText(new Date(year, month, monday + 7)),
    };
  }
  return {
    start: budgetDateText(new Date(year, month, 1)),
    end: budgetDateText(new Date(year, month + 1, 1)),
  };
}
