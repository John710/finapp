/**
 * FinApp — the two primitives every statement parser needs: an amount and a
 * day.
 *
 * They live here rather than in the import route because three parsers (CSV,
 * OFX, QIF, CAMT) and the route itself read bank text with them. Both functions
 * are pure and total: they answer `null` instead of throwing, so one bad cell
 * becomes one warning.
 */
import Decimal from "decimal.js";

// numeric(24,12) holds twelve integer digits.
export const MAX_AMOUNT = new Decimal("1e12");
// U+2212, the typographic minus some exports use; built from its code so the
// source stays plain ASCII.
const MINUS_SIGN = String.fromCharCode(0x2212);

/**
 * Parse a bank-formatted amount into a Decimal, or null when it is not a number.
 * Spaces, NBSP and apostrophes are grouping; the LAST separator ('.' or ',') is
 * the decimal point, so "1,234.56", "1.234,56" and "1 234,56" all read 1234.56.
 * A single separator is always the decimal point ("1,5" → 1.5). Grouping must
 * come in threes, so "12.34.5" is garbage rather than a guess.
 */
export function parseAmount(raw: unknown): Decimal | null {
  if (raw === null || raw === undefined) return null;
  // \s already covers NBSP and the narrow NBSP banks use for grouping
  let str = String(raw).trim().replace(/[\s']/g, "").split(MINUS_SIGN).join("-");
  let sign = "";
  if (str.startsWith("-") || str.startsWith("+")) {
    sign = str[0] === "-" ? "-" : "";
    str = str.slice(1);
  }
  if (!/^[\d.,]+$/.test(str) || !/\d/.test(str)) return null;

  const lastDot = str.lastIndexOf(".");
  const lastComma = str.lastIndexOf(",");
  const decimalAt = Math.max(lastDot, lastComma);
  let intPart = str;
  let fracPart = "";
  if (decimalAt >= 0) {
    const decimalChar = str[decimalAt];
    const count = str.split(decimalChar).length - 1;
    // "1,234,567" — the only separator repeats, so it is grouping, not a decimal point
    if (count > 1 && (lastDot < 0 || lastComma < 0)) {
      intPart = str;
    } else {
      intPart = str.slice(0, decimalAt);
      fracPart = str.slice(decimalAt + 1);
      if (!/^\d*$/.test(fracPart)) return null;
    }
  }
  if (/[.,]/.test(intPart)) {
    const grouping = intPart.match(/[.,]/)?.[0];
    if (!grouping) return null;
    // One grouping character, groups of three after the first.
    if (intPart.includes(grouping === "." ? "," : ".")) return null;
    const groups = intPart.split(grouping);
    if (!/^\d{1,3}$/.test(groups[0] ?? "") || groups.slice(1).some((g) => !/^\d{3}$/.test(g)))
      return null;
    intPart = groups.join("");
  }
  if (intPart === "" && fracPart === "") return null;
  const value = new Decimal(`${sign}${intPart || "0"}.${fracPart || "0"}`);
  if (!value.isFinite() || value.abs().gte(MAX_AMOUNT)) return null;
  return value;
}

export function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || y < 1000 || y > 9999) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/**
 * Parse a CSV date into 'YYYY-MM-DD' or null. ISO dates are unambiguous and
 * always accepted; otherwise `format` decides whether "03/04/2026" is the 3rd of
 * April or the 4th of March. A trailing time ("05.03.2026 12:34:56", as Tinkoff
 * exports) is ignored. Impossible days (31.02) are null, never a rollover.
 */
export function parseDate(raw: unknown, format = "YYYY-MM-DD"): string | null {
  const str = String(raw ?? "").trim();
  const time = "(?:[ T]\\d{1,2}:\\d{2}(?::\\d{2})?)?$";
  let y: number, m: number, d: number;
  const iso = str.match(new RegExp(`^(\\d{4})-(\\d{1,2})-(\\d{1,2})${time}`));
  const local = str.match(new RegExp(`^(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})${time}`));
  if (iso) {
    [y, m, d] = iso.slice(1, 4).map(Number) as [number, number, number];
  } else if (local) {
    const [a, b, year] = local.slice(1, 4).map(Number) as [number, number, number];
    y = year;
    if (format === "MM/DD/YYYY") {
      m = a;
      d = b;
    } else {
      d = a;
      m = b;
    }
  } else {
    return null;
  }
  if (!validDay(y, m, d)) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
