/** Shared iCalendar TEXT and line serialization (RFC 5545). */
const FOLD_AT = 75;
const encoder = new TextEncoder();

export function escapeCalendarText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll(/\r\n|\r|\n/g, "\\n");
}

function fold(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let width = 0;

  for (const character of line) {
    const size = encoder.encode(character).length;
    if (width + size > FOLD_AT) {
      parts.push(current);
      current = " ";
      width = 1;
    }
    current += character;
    width += size;
  }

  parts.push(current);
  return parts;
}

export function serializeCalendarLines(lines: readonly string[]): string {
  return lines
    .flatMap(fold)
    .map((line) => line + "\r\n")
    .join("");
}
