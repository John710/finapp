import { escapeCalendarText, serializeCalendarLines } from "../ical-text.ts";
import { type ProjectedOccurrence, shiftDays } from "./recurring-schedule.ts";

// RFC 5545 feed for external calendar clients. It takes the merged projection
// (subscriptions and debt installments, mergeOccurrences); every row needs
// date, amount, currency, user_id, name and optionally account_name.
// Occurrences are materialised as
// plain all-day VEVENTs instead of RRULEs: the schedule needs the anchor,
// payment-limit and skip-exception rules from recurring-schedule.js, which no
// calendar client can express, and a client that cannot see the exceptions would
// show payments the user already cancelled.

function utcStamp(iso: string): string {
  return iso.slice(0, 19).replace(/[-:]/g, "") + "Z";
}

function dayValue(dateStr: string): string {
  return dateStr.replace(/-/g, "");
}

// Amounts arrive as numeric(24,12) strings. Trimming the padding keeps the exact
// stored value; parsing through a float would not.
function trimAmount(value: unknown): string {
  const raw = String(value ?? "");
  if (!raw.includes(".")) return raw;
  return raw.replace(/0+$/, "").replace(/\.$/, "");
}

// Debt installments get their own UID namespace: an installment id and a rule
// id may be equal, and a changed UID would duplicate the event in the client.
function eventUid(occurrence: ProjectedOccurrence, uidHost: string): string {
  const owner = occurrence.user_id ?? 0;
  if (occurrence.kind === "debt_installment") {
    return `finapp-debt-${owner}-${occurrence.installment_id}-${occurrence.date}@${uidHost}`;
  }
  return `finapp-${owner}-${occurrence.rule_id}-${occurrence.date}@${uidHost}`;
}

function eventLines(occurrence: ProjectedOccurrence, uidHost: string, stamp: string): string[] {
  const day = dayValue(occurrence.date);
  const amount = trimAmount(occurrence.amount);
  const summary = occurrence.name || `${amount} ${occurrence.currency || ""}`.trim();
  const lines = [
    "BEGIN:VEVENT",
    `UID:${eventUid(occurrence, uidHost)}`,
    `DTSTAMP:${stamp}`,
    `SUMMARY:${escapeCalendarText(summary)}`,
    `DTSTART;VALUE=DATE:${day}`,
    `DTEND;VALUE=DATE:${dayValue(shiftDays(occurrence.date, 1))}`,
    `DESCRIPTION:${escapeCalendarText([amount, occurrence.currency, occurrence.account_name].filter(Boolean).join(" · "))}`,
    "STATUS:CONFIRMED",
    "TRANSP:TRANSPARENT",
  ];
  if (occurrence.paid) lines.push(`X-FINAPP-PAID:${day}`);
  lines.push("END:VEVENT");
  return lines;
}

export function buildFeed(
  occurrences: ProjectedOccurrence[],
  {
    calendarName = "FinApp payments",
    uidHost = "finapp",
    generatedAt,
  }: { calendarName?: string; uidHost?: string; generatedAt?: string } = {},
): string {
  const stamp = utcStamp(generatedAt ?? new Date().toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FinApp//Recurring//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:" + escapeCalendarText(calendarName),
    "X-WR-TIMEZONE:UTC",
  ];
  for (const occurrence of occurrences) {
    if (!occurrence?.date || occurrence.skipped) continue;
    lines.push(...eventLines(occurrence, uidHost, stamp));
  }
  lines.push("END:VCALENDAR");
  return serializeCalendarLines(lines);
}
