/** Shared Web Push delivery. Adapters provide guarded HTTP and owner-scoped storage. */
import { generateRequestDetails } from "web-push";

type Subscription = { endpoint: string; p256dh: string; auth: string };
type Vapid = { subject: string; publicKey: string; privateKey: string };
type RequestDetails = { headers: Record<string, string>; body: Buffer | undefined };

export async function deliverWebPush(options: {
  subscriptions: readonly Subscription[];
  vapid: Vapid;
  payload: string;
  post(endpoint: string, request: RequestDetails): Promise<number>;
  retire(subscription: Subscription): Promise<unknown>;
}): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  async function send(subscription: Subscription) {
    let status: number;
    try {
      if (new URL(subscription.endpoint).protocol !== "https:") {
        failed++;
        return;
      }
      const request = generateRequestDetails(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        options.payload,
        { vapidDetails: options.vapid },
      );
      status = await options.post(subscription.endpoint, {
        headers: Object.fromEntries(
          Object.entries(request.headers).map(([name, value]) => [name, String(value)]),
        ),
        body: request.body ?? undefined,
      });
    } catch {
      // Transport failures may contain endpoint credentials. Report counts only.
      failed++;
      return;
    }
    if (status >= 200 && status < 300) {
      sent++;
      return;
    }
    failed++;
    if (status === 404 || status === 410) {
      await options.retire(subscription).catch(() => undefined);
    }
  }
  for (let offset = 0; offset < options.subscriptions.length; offset += 5) {
    await Promise.all(options.subscriptions.slice(offset, offset + 5).map(send));
  }
  return { sent, failed };
}
