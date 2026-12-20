/** Shared target parsing and delivery through guarded application transports. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { createNotificationGateway } from "@/lib/notification-gateway-core";
import { splitShoutrrrTargets } from "@/lib/notification-targets";

const execFileAsync = promisify(execFile);
export type ShoutrrrMessage = { title?: string; message: string };

export function createShoutrrrDelivery(adapter: {
  binary: string;
  decrypt(value: string): string | null;
  webhookBody?(title: string | undefined, message: string): string;
  postWebhook(url: string, body: string): Promise<number>;
  gateway(): ReturnType<typeof createNotificationGateway>;
}) {
  return async (encrypted: string | null | undefined, { title, message }: ShoutrrrMessage) => {
    let value: string | null = null;
    try {
      if (encrypted) value = adapter.decrypt(encrypted);
    } catch {
      // A broken stored secret cannot be used as a URL.
    }
    const targets = value ? splitShoutrrrTargets(value) : [];
    if (!targets.length) throw new Error("Shoutrrr URL is required");

    let failed = 0;
    for (const target of targets) {
      try {
        if (/^https?:\/\//i.test(target)) {
          const status = await adapter.postWebhook(
            target,
            adapter.webhookBody?.(title, message) ??
              JSON.stringify({
                title,
                text: title ? title + "\n" + message : message,
                message,
                priority: 5,
              }),
          );
          if (status < 200 || status >= 300) failed++;
          continue;
        }
        const gateway = await adapter.gateway();
        try {
          const args = ["send", "--url", target, "--message", message];
          if (title) args.push("--title", title);
          await execFileAsync(adapter.binary, args, {
            timeout: 30_000,
            env: {
              ...process.env,
              SUITE_NOTIFICATION_GATEWAY: gateway.address,
              SUITE_NOTIFICATION_GATEWAY_TOKEN: gateway.token,
            },
          });
        } finally {
          await gateway.close();
        }
      } catch {
        // Webhook responses, errors and CLI output may contain complete destination secrets.
        failed++;
      }
    }
    if (failed) throw new Error("Shoutrrr delivery failed for " + failed + " target(s)");
  };
}
