/** Shared decimal-integer cases, also consumed by HomeBro's dependency-free inline parser. */
/** @type {Array<[string | undefined, number]>} */
export const validIntegers = [
  [undefined, 10],
  ["", 10],
  ["   ", 10],
  ["1", 1],
  [" 42 ", 42],
  ["0007", 7],
  ["65535", 65535],
];
export const invalidIntegers = [
  "0",
  "-1",
  "1.5",
  "1e2",
  "0x10",
  "Infinity",
  "NaN",
  "12ms",
  "+1",
  "9007199254740992",
];
