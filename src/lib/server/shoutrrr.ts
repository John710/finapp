/** FinApp guarded transport for the shared Shoutrrr sender. */
import { createShoutrrrDelivery } from "@/lib/shoutrrr-delivery";
import { decrypt } from "../crypto.ts";
import { guardedFetch } from "./http-fetch.ts";
import { notificationGateway } from "./notification-gateway.ts";
import { assertUrlAllowed } from "./ssrf.ts";

export const sendShoutrrr = createShoutrrrDelivery({
  binary: "finapp-shoutrrr",
  decrypt: (value) => decrypt(value) ?? null,
  gateway: notificationGateway,
  webhookBody: (title, message) => JSON.stringify({ title, text: title + "\n" + message }),
  async postWebhook(url, body) {
    await assertUrlAllowed(url);
    const response = await guardedFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    await response.body?.cancel().catch(() => undefined);
    return response.status;
  },
});
