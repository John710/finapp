/** Once-secret key management uses cookie authority; domains bind ownership-scoped storage. */
import { createApiKeyToken } from "@/lib/api-key-token";
import type { createProfileApi } from "@/lib/profile-api";
import { type ProfileApiKey, ProfileError } from "@/lib/profile-contract";

type Id = string | number;
export type KeyRecord = {
  id: Id;
  name: string;
  last4: string | null;
  createdAt: Date | string;
  lastUsedAt: Date | string | null;
};
export function profileTimestamp(value: string | Date): string {
  if (value instanceof Date) return value.toISOString();
  const normalized = value.replace(" ", "T");
  return new Date(
    /(?:Z|[+-]\d\d:?\d\d)$/.test(normalized) ? normalized : normalized + "Z",
  ).toISOString();
}
export function createProfileKeyApi(adapter: {
  profile: ReturnType<typeof createProfileApi>;
  token: { prefix?: string; encoding?: "hex" | "base64url" };
  list(owner: Id): Promise<KeyRecord[]>;
  create(owner: Id, record: { name: string; tokenHash: string; last4: string }): Promise<KeyRecord>;
  remove(owner: Id, id: string): Promise<boolean>;
}) {
  const dto = (record: KeyRecord): ProfileApiKey => ({
    id: record.id,
    name: record.name,
    last4: record.last4,
    createdAt: profileTimestamp(record.createdAt),
    lastUsedAt: record.lastUsedAt ? profileTimestamp(record.lastUsedAt) : null,
  });
  return {
    GET: (request: Request) =>
      adapter.profile.handle(request, async () => {
        const owner = await adapter.profile.current(request);
        return Response.json({ keys: (await adapter.list(owner.id)).map(dto), ok: true });
      }),
    POST: (request: Request) =>
      adapter.profile.handle(
        request,
        async () => {
          const owner = await adapter.profile.current(request);
          const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
          if (typeof body?.name !== "string" || !body.name.trim() || body.name.trim().length > 100)
            throw new ProfileError(400);
          const { token, tokenHash, last4 } = createApiKeyToken(adapter.token);
          const key = await adapter.create(owner.id, { name: body.name.trim(), tokenHash, last4 });
          // token/ok preserve Familee's older caller; no subsequent response includes the secret.
          return Response.json(
            { key: dto(key), onceSecret: token, token, ok: true },
            { status: 201 },
          );
        },
        true,
      ),
    DELETE: (request: Request, id: string) =>
      adapter.profile.handle(
        request,
        async () => {
          const owner = await adapter.profile.current(request);
          if (!(await adapter.remove(owner.id, id))) throw new ProfileError(404);
          return Response.json({ success: true, ok: true });
        },
        true,
      ),
  };
}
