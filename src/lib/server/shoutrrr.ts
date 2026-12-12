/**
 * FinApp — shoutrrr notifications (webhooks and the shoutrrr CLI services).
 * Ported from the former Fastify plugin; the SSRF guard and secret redaction
 * rules are the suite standard from HomeHub.
 *
 * The user's encrypted shoutrrr value may hold several targets (newlines, or
 * legacy commas before another scheme — a comma inside one target's query,
 * e.g. Telegram `chats=a,b`, never splits). http(s) webhooks are POSTed through
 * the guarded fetch, which re-checks the exact address at connect time; every
 * other service goes through the finapp-shoutrrr helper, whose dialer reaches
 * the destination only via the CONNECT gateway in notification-gateway.ts —
 * the gateway resolves and SSRF-checks the host and pins the checked address,
 * so the CLI cannot be rebinding-redirected to a private target.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { decrypt } from "../crypto.ts";
import { guardedFetch } from "./http-fetch.ts";
import { notificationGateway } from "./notification-gateway.ts";
import { splitShoutrrrTargets } from "./notify-types.ts";
import { assertUrlAllowed } from "./ssrf.ts";

const execFileAsync = promisify(execFile);

// Errors from this path can surface in API responses; never include the full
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

export interface ShoutrrrMessage {
  title?: string;
  message: string;
}

export async function sendShoutrrr(
  encryptedUrl: string | null | undefined,
  { title, message }: ShoutrrrMessage,
): Promise<void> {
  const url = decrypt(encryptedUrl);
  if (!url) {
    throw new Error("Shoutrrr URL is required");
  }

  const urls = splitShoutrrrTargets(String(url));
  const errors: string[] = [];

  for (const u of urls) {
    if (u.startsWith("http://") || u.startsWith("https://")) {
      // Generic webhook fallback, through the connect-time-guarded fetch
      try {
        await assertUrlAllowed(u);
        const res = await guardedFetch(u, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, text: `${title}\n${message}` }),
          redirect: "follow",
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.warn({ status: res.status, body: text.slice(0, 300) }, "Shoutrrr webhook failed");
          errors.push(`Webhook ${maskUrl(u)} responded with HTTP ${res.status}`);
        }
      } catch (err) {
        const e = err as Error & { name: string };
        console.warn({ err: e.message, url: maskUrl(u) }, "Shoutrrr webhook error");
        errors.push(
          `Webhook ${maskUrl(u)} failed: ${e.name === "TimeoutError" ? "timeout" : "network error"}`,
        );
      }
      continue;
    }

    // Use the finapp-shoutrrr helper for all other services (gotify, discord,
    // telegram, slack, email, etc.): it dials only through the CONNECT gateway.
    const gateway = await notificationGateway();
    try {
      const args = ["send", "--url", u, "--message", message];
      if (title) {
        args.push("--title", title);
      }
      await execFileAsync("finapp-shoutrrr", args, {
        timeout: 30000,
        env: {
          ...process.env,
          FINAPP_NOTIFICATION_GATEWAY: gateway.address,
          FINAPP_NOTIFICATION_GATEWAY_TOKEN: gateway.token,
        },
      });
    } catch (err) {
      const e = err as { stderr?: unknown };
      console.warn(
        { stderr: redactUrlSecrets(String(e.stderr || ""), u).slice(0, 300) },
        "Shoutrrr CLI failed",
      );
      errors.push(`Shoutrrr (${maskUrl(u)}) failed`);
    } finally {
      await gateway.close();
    }
  }

  if (errors.length) {
    throw new Error(errors.join("; "));
  }
}
