/** Parse both newline lists and legacy commas before a new target URL. */
export function splitShoutrrrTargets(value: string): string[] {
  return value
    .split(/\r?\n|,\s*(?=[a-zA-Z][a-zA-Z0-9+.-]*:\/\/)/)
    .map((target) => target.trim())
    .filter(Boolean);
}
