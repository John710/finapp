/**
 * FinApp MCP — exact decimal-string helpers.
 *
 * Money arrives from the model as a decimal string ("1250.50"). The FinApp API
 * accepts a JSON number, but validation happens here on the string form, so no
 * float ever decides whether a split sums up or an amount is allowed.
 */

const DECIMAL_RE = /^(-?)(\d+)(?:\.(\d+))?$/;
const API_MAX = "1000000000000"; // the API rejects amounts above 1e12

function parse(value) {
  if (typeof value !== "string") return null;
  const match = DECIMAL_RE.exec(value.trim());
  if (!match) return null;
  return { negative: match[1] === "-", intPart: match[2], fracPart: match[3] ?? "" };
}

function toScaled(parts, scale) {
  const digits = `${parts.intPart}${parts.fracPart.padEnd(scale, "0")}`;
  const value = BigInt(digits);
  return parts.negative ? -value : value;
}

/** True when the value is a plain decimal string (optional minus, no exponent). */
export function isDecimalString(value) {
  return parse(value) !== null;
}

/** -1, 0 or 1 for a < b, a == b, a > b, compared exactly. Both must be valid. */
export function compareDecimal(a, b) {
  const left = parse(a);
  const right = parse(b);
  const scale = Math.max(left.fracPart.length, right.fracPart.length);
  const diff = toScaled(left, scale) - toScaled(right, scale);
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

export function decimalEquals(a, b) {
  return compareDecimal(a, b) === 0;
}

/** True for a decimal string strictly greater than zero. */
export function isPositiveDecimal(value) {
  const parts = parse(value);
  return parts !== null && !parts.negative && /[1-9]/.test(`${parts.intPart}${parts.fracPart}`);
}

/** True when a positive amount also fits the API limit of 1e12. */
export function isValidApiAmount(value) {
  return isPositiveDecimal(value) && compareDecimal(value, API_MAX) <= 0;
}

/** Exact comparison of the sum of decimal strings against a target string. */
export function decimalSumEquals(values, target) {
  const parsed = values.map(parse);
  const goal = parse(target);
  if (parsed.some((part) => part === null) || goal === null) return false;
  const scale = Math.max(goal.fracPart.length, ...parsed.map((part) => part.fracPart.length));
  const sum = parsed.reduce((total, part) => total + toScaled(part, scale), 0n);
  return sum === toScaled(goal, scale);
}

/** Converts a validated decimal string to the JSON number the API expects. */
export function toApiNumber(value) {
  return Number(value);
}
