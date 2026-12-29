/** Shared cookie-authority profile handlers; application adapters own SQL names and error envelopes. */

import type { createAvatarStore } from "@/lib/avatar-store";
import {
  identityPatch,
  ProfileError,
  type ProfileIdentity,
  visibleEmail,
} from "@/lib/profile-contract";
import { isUniqueViolation } from "@/lib/sql-errors";

type Id = string | number;
export type ProfileRecord = {
  id: Id;
  name: string;
  username: string | null;
  displayUsername: string | null;
  email: string;
  image: string | null;
  locale: string | null;
  legacyAvatar?: boolean;
};
export function createProfileApi(adapter: {
  actor(request: Request): Promise<Id | null>;
  read(id: Id): Promise<ProfileRecord | null>;
  update(
    id: Id,
    patch: {
      name?: string;
      username?: string | null;
      displayUsername?: string | null;
      locale?: string | null;
      image?: string | null;
      clearLegacyAvatar?: boolean;
    },
  ): Promise<void>;
  origin(request: Request): Response | null | Promise<Response | null>;
  error(request: Request, status: number): Response | Promise<Response>;
  locales: readonly string[];
  hasPassword?(id: Id): Promise<boolean>;
  legacyAvatarUrl?: string;
  avatar: ReturnType<typeof createAvatarStore>;
}) {
  async function current(request: Request) {
    // These routes delegate authority only to a cookie, never to a bearer token plus another cookie.
    if (request.headers.has("authorization")) throw new ProfileError(403);
    const id = await adapter.actor(request);
    if (id === null) throw new ProfileError(401);
    const row = await adapter.read(id);
    if (!row) throw new ProfileError(401);
    return row;
  }
  const identity = (row: ProfileRecord): ProfileIdentity => ({
    id: row.id,
    displayName: row.name,
    username: row.username,
    email: visibleEmail(row.email),
    avatarUrl: row.image || (row.legacyAvatar ? (adapter.legacyAvatarUrl ?? null) : null),
    preferredLocale: row.locale,
  });
  async function handle(request: Request, operation: () => Promise<Response>, mutation = false) {
    if (mutation) {
      const rejected = await adapter.origin(request);
      if (rejected) return rejected;
    }
    try {
      return await operation();
    } catch (error) {
      const apiStatus =
        error && typeof error === "object"
          ? (error as { statusCode?: unknown }).statusCode
          : undefined;
      return adapter.error(
        request,
        error instanceof ProfileError
          ? error.status
          : isUniqueViolation(error)
            ? 409
            : typeof apiStatus === "number" && [400, 401, 403, 404, 409, 422].includes(apiStatus)
              ? apiStatus
              : 500,
      );
    }
  }
  return {
    current,
    handle,
    GET: (request: Request) =>
      handle(request, async () => Response.json(identity(await current(request)))),
    PATCH: (request: Request) =>
      handle(
        request,
        async () => {
          const row = await current(request);
          const body = await request.json().catch(() => null);
          const clearingUsername = body?.username === null && Boolean(row.username);
          const usernameRequired = clearingUsername && Boolean(await adapter.hasPassword?.(row.id));
          const patch = identityPatch(body, adapter.locales, usernameRequired);
          if (!row.username && patch.username === null) {
            delete patch.username;
            delete patch.displayUsername;
          }
          if (Object.keys(patch).length) await adapter.update(row.id, patch);
          const updated = await adapter.read(row.id);
          if (!updated) throw new ProfileError(401);
          return Response.json(identity(updated));
        },
        true,
      ),
    POST_AVATAR: (request: Request) =>
      handle(
        request,
        async () => {
          const row = await current(request),
            url = await adapter.avatar.prepare(row.id, request);
          // On an uncertain database result keep the prepared file; it may already be referenced.
          await adapter.update(row.id, { image: url, clearLegacyAvatar: true });
          await adapter.avatar.remove(row.id, row.image);
          const updated = await adapter.read(row.id);
          if (!updated) throw new ProfileError(401);
          return Response.json({ ...identity(updated), image: updated.image });
        },
        true,
      ),
    DELETE_AVATAR: (request: Request) =>
      handle(
        request,
        async () => {
          const row = await current(request);
          await adapter.update(row.id, { image: null, clearLegacyAvatar: true });
          await adapter.avatar.remove(row.id, row.image);
          const updated = await adapter.read(row.id);
          if (!updated) throw new ProfileError(401);
          return Response.json({ ...identity(updated), image: null });
        },
        true,
      ),
    GET_AVATAR: (request: Request, filename: string) =>
      handle(request, async () => {
        const row = await current(request);
        return adapter.avatar.read(row.id, filename, row.image);
      }),
  };
}
