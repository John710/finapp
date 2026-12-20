/** Shared cookie-only settings for browser push and notification targets. */
import { generateVAPIDKeys } from "web-push";
import { z } from "zod";
import type { createProfileApi } from "@/lib/profile-api";
import { ProfileError } from "@/lib/profile-contract";
import { FixedWindowCounter } from "@/lib/rate-limit-store";

type Id = string | number;
type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
type Vapid = { publicKey: string; privateKey: string; subject: string };
const endpoint = z
  .string()
  .max(768)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.hash;
  });
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate"), email: z.string().trim().max(248).email() }),
  z.object({ action: z.literal("delete-vapid") }),
  z.object({
    action: z.literal("subscribe"),
    publicKey: z.string().min(1).max(255),
    subscription: z.object({
      endpoint,
      keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(500) }),
    }),
  }),
  z.object({ action: z.literal("unsubscribe"), endpoint }),
  z.object({
    action: z.literal("save-shoutrrr"),
    url: z.string().trim().min(1).max(8192).nullable(),
  }),
  z.object({ action: z.literal("test-bell") }),
  z.object({ action: z.literal("test-push") }),
  z.object({ action: z.literal("test-shoutrrr") }),
]);

export function createProfileDeliveryApi<Owner extends Id>(adapter: {
  profile: ReturnType<typeof createProfileApi>;
  owner(id: Id): Owner;
  state(
    id: Owner,
    endpoint: string | null,
  ): Promise<{
    publicKey: string | null;
    subjectEmail: string | null;
    shoutrrrConfigured: boolean;
    subscribed: boolean;
  }>;
  setVapid(id: Owner, keys: Vapid | null): Promise<void>;
  subscribe(id: Owner, publicKey: string, subscription: Subscription): Promise<void>;
  unsubscribe(id: Owner, endpoint: string): Promise<void>;
  saveShoutrrr(id: Owner, targets: string | null): Promise<void>;
  testBell(id: Owner): Promise<void>;
  testPush(id: Owner): Promise<{ sent: number; failed: number }>;
  testShoutrrr(id: Owner): Promise<void>;
}) {
  const { current, handle } = adapter.profile;
  const testRequests = new FixedWindowCounter();
  return {
    GET: (request: Request) =>
      handle(request, async () => {
        const id = adapter.owner((await current(request)).id);
        const requested = new URL(request.url).searchParams.get("endpoint");
        if (requested !== null && !endpoint.safeParse(requested).success)
          throw new ProfileError(400);
        return Response.json(await adapter.state(id, requested));
      }),
    POST: (request: Request) =>
      handle(
        request,
        async () => {
          const id = adapter.owner((await current(request)).id);
          const parsed = actions.safeParse(await request.json().catch(() => null));
          if (!parsed.success) throw new ProfileError(400);
          const input = parsed.data;
          if (input.action.startsWith("test-") && testRequests.reserve(String(id), 60_000) > 5) {
            throw new ProfileError(429);
          }
          switch (input.action) {
            case "generate": {
              const keys = generateVAPIDKeys();
              await adapter.setVapid(id, { ...keys, subject: "mailto:" + input.email });
              return Response.json({ publicKey: keys.publicKey });
            }
            case "delete-vapid":
              await adapter.setVapid(id, null);
              break;
            case "subscribe":
              await adapter.subscribe(id, input.publicKey, input.subscription);
              break;
            case "unsubscribe":
              await adapter.unsubscribe(id, input.endpoint);
              break;
            case "save-shoutrrr":
              await adapter.saveShoutrrr(id, input.url);
              break;
            case "test-bell":
              await adapter.testBell(id);
              break;
            case "test-push":
              return Response.json(await adapter.testPush(id));
            case "test-shoutrrr":
              await adapter.testShoutrrr(id);
              break;
          }
          return Response.json({ success: true });
        },
        true,
      ),
  };
}
