import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * FinApp web — the hashes of the inline scripts of the exported pages.
 *
 * The interface is a static export, so every page carries a small inline script (the hydration
 * payload). The backend keeps a strict Content-Security-Policy, and a hash is the way to allow
 * exactly those scripts without 'unsafe-inline': this file is written next to the export and read by
 * the backend when it starts (backend/server.js).
 */

const out = path.join(import.meta.dirname, "..", "out");

function* htmlFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(full);
    else if (entry.name.endsWith(".html")) yield full;
  }
}

/** An inline script: a <script> tag without a src attribute. */
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;

const hashes = new Set();
for (const file of htmlFiles(out)) {
  const html = fs.readFileSync(file, "utf8");
  for (const match of html.matchAll(INLINE_SCRIPT)) {
    const body = match[1];
    if (!body) continue;
    const digest = crypto.createHash("sha256").update(body, "utf8").digest("base64");
    hashes.add(`'sha256-${digest}'`);
  }
}

fs.writeFileSync(
  path.join(out, "csp-hashes.json"),
  `${JSON.stringify([...hashes], null, 2)}\n`,
  "utf8",
);

console.log(`[csp-hashes] ${hashes.size} inline script(s) hashed`);
