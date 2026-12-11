import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { FastifyInstance } from "fastify";
import fp from "fastify-plugin";
import { decrypt } from "../services/crypto.js";
import { env } from "../services/env.ts";
import { isPrivateTarget, parseAllowedHosts } from "../services/network.js";

const execFileAsync = promisify(execFile);

// When true, notification targets (http(s) webhooks AND shoutrrr service URLs)
// that resolve to private/loopback addresses are rejected and webhook redirects
// are not followed (SSRF protection for multi-user deployments). On by
// default; an admin whose users notify services on the local network
// (e.g. a local Gotify) opts out with SHOUTRRR_BLOCK_PRIVATE_TARGETS=false.
export function blockPrivateTargets(value: string | undefined): boolean {
  return !["0", "false", "no", "off"].includes(
    String(value ?? "")
      .trim()
      .toLowerCase(),
  );
}
const BLOCK_PRIVATE_TARGETS = blockPrivateTargets(env.SHOUTRRR_BLOCK_PRIVATE_TARGETS);
// Hosts exempt from the guard, e.g. a self-hosted Gotify behind split-horizon DNS
const ALLOWED_HOSTS = parseAllowedHosts(env.SHOUTRRR_ALLOWED_HOSTS);

// Errors from this plugin can surface in API responses; never include the full
// URL — Shoutrrr URLs embed bot tokens and API keys in userinfo/query.
// Only scheme://host[:port] is safe: paths carry tokens (gotify, telegram, discord).
export function maskUrl(u: string): string {
  try {
    const p = new URL(u);
    return `${p.protocol}//${p.host}`;
  } catch {
    return "invalid-url";
  }
}

// Replaces userinfo, every path segment and query values of `u` (and the URL
// itself) in CLI output with ***, so stderr can be logged safely.
export function redactUrlSecrets(text: unknown, u: string): string {
  let out = String(text ?? "");
  const secrets = new Set<string>([u]);
  try {
    const p = new URL(u);
    for (const s of [
      p.username,
      p.password,
      ...p.pathname.split("/"),
      ...p.searchParams.values(),
    ]) {
      if (!s) continue;
      secrets.add(s);
      try {
        secrets.add(decodeURIComponent(s));
      } catch {
        /* keep raw */
      }
    }
    for (const v of p.search.slice(1).split("&")) {
      const val = v.includes("=") ? v.slice(v.indexOf("=") + 1) : "";
      if (val) secrets.add(val);
    }
  } catch {
    /* unparsable URL: redact it whole */
  }
  for (const s of [...secrets].filter(Boolean).sort((a, b) => b.length - a.length)) {
    out = out.split(s).join("***");
  }
  return out;
}

interface ShoutrrrMessage {
  title?: string;
  message: string;
}

async function shoutrrrPlugin(fastify: FastifyInstance) {
  async function sendShoutrrr(encryptedUrl: string, { title, message }: ShoutrrrMessage) {
    const url = decrypt(encryptedUrl);
    if (!url) {
      throw new Error("Shoutrrr URL is required");
    }

    const urls = url
      .split(",")
      .map((u: string) => u.trim())
      .filter(Boolean);
    const errors: string[] = [];

    for (const u of urls) {
      if (BLOCK_PRIVATE_TARGETS && (await isPrivateTarget(u, { allowedHosts: ALLOWED_HOSTS }))) {
        fastify.log.warn({ url: maskUrl(u) }, "Shoutrrr target on a private address blocked");
        errors.push(`Target ${maskUrl(u)} is on a private network address, which is not allowed`);
        continue;
      }
      if (u.startsWith("http://") || u.startsWith("https://")) {
        // Generic webhook fallback
        try {
          const res = await fetch(u, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title, text: `${title}\n${message}` }),
            // A redirect could point the checked public host at a private one
            redirect: BLOCK_PRIVATE_TARGETS ? "manual" : "follow",
            signal: AbortSignal.timeout(15000),
          });
          if (!res.ok) {
            const text = await res.text().catch(() => "");
            fastify.log.warn(
              { status: res.status, body: text.slice(0, 300) },
              "Shoutrrr webhook failed",
            );
            errors.push(`Webhook ${maskUrl(u)} responded with HTTP ${res.status}`);
          }
        } catch (err) {
          const e = err as Error & { name: string };
          fastify.log.warn({ err: e.message, url: maskUrl(u) }, "Shoutrrr webhook error");
          errors.push(
            `Webhook ${maskUrl(u)} failed: ${e.name === "TimeoutError" ? "timeout" : "network error"}`,
          );
        }
        continue;
      }

      // Use shoutrrr CLI for all other services (gotify, discord, telegram, slack, email, etc.)
      try {
        const args = ["send", "--url", u, "--message", message];
        if (title) {
          args.push("--title", title);
        }
        await execFileAsync("shoutrrr", args, { timeout: 30000 });
      } catch (err) {
        const e = err as { stderr?: unknown };
        fastify.log.warn(
          { stderr: redactUrlSecrets(String(e.stderr || ""), u).slice(0, 300) },
          "Shoutrrr CLI failed",
        );
        errors.push(`Shoutrrr (${maskUrl(u)}) failed`);
      }
    }

    if (errors.length) {
      throw new Error(errors.join("; "));
    }
  }

  fastify.decorate("sendShoutrrr", sendShoutrrr);
}

export default fp(shoutrrrPlugin, { name: "shoutrrr" });
