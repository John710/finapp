/** Stable bounded keys keep arbitrary URLs and entity names out of indexed database fields. */
import { createHash } from "node:crypto";

export function stateKey(value: string): string {
  return value.length <= 191 ? value : `sha256:${createHash("sha256").update(value).digest("hex")}`;
}
