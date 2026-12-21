/** Cookie-only credential/session transport. Tokens are used internally for revocation, never DTOs. */
import { APIError } from "better-auth/api";
import type { createProfileApi } from "@/lib/profile-api";
import { type ProfileCredentials, ProfileError, type ProfileSession } from "@/lib/profile-contract";

type Session = {
  id: string | number;
  token: string;
  userAgent?: string | null;
  ipAddress?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};
export type ProfileAuthApi = {
  getSession(input: { headers: Headers }): Promise<{ session: { id: string | number } } | null>;
  listSessions(input: { headers: Headers }): Promise<Session[]>;
  listUserAccounts(input: {
    headers: Headers;
  }): Promise<{ id: string | number; providerId: string }[]>;
  revokeSession(input: { headers: Headers; body: { token: string } }): Promise<unknown>;
  revokeOtherSessions(input: { headers: Headers }): Promise<unknown>;
  unlinkAccount(input: { headers: Headers; body: { accountId: string } }): Promise<unknown>;
};
export function createProfileAuthApi(adapter: {
  profile: ReturnType<typeof createProfileApi>;
  api: ProfileAuthApi;
  providerName: string | null;
  hasPassword(id: string | number): Promise<boolean>;
  twoFactorEnabled(id: string | number): Promise<boolean>;
}) {
  const { current, handle } = adapter.profile;
  const iso = (value: string | Date) => new Date(value).toISOString();
  return {
    GET_CREDENTIALS: (request: Request) =>
      handle(request, async () => {
        const row = await current(request),
          accounts = await adapter.api.listUserAccounts({ headers: request.headers });
        const oidc = accounts.find((account) => account.providerId === "oidc");
        const facts: ProfileCredentials = {
          hasPassword: await adapter.hasPassword(row.id),
          oidcLinked: !!oidc,
          oidcAccountId: oidc ? String(oidc.id) : null,
          providerName: adapter.providerName,
          twoFactorEnabled: await adapter.twoFactorEnabled(row.id),
        };
        return Response.json(facts);
      }),
    DELETE_CREDENTIALS: (request: Request) =>
      handle(
        request,
        async () => {
          const row = await current(request);
          const body = (await request.json().catch(() => null)) as { accountId?: unknown } | null;
          if (typeof body?.accountId !== "string") throw new ProfileError(400);
          const accounts = await adapter.api.listUserAccounts({ headers: request.headers });
          const target = accounts.find(
            (account) => account.providerId === "oidc" && String(account.id) === body.accountId,
          );
          if (!target) throw new ProfileError(404);
          if (!(await adapter.hasPassword(row.id))) throw new ProfileError(403);
          await adapter.api.unlinkAccount({
            headers: request.headers,
            body: { accountId: String(target.id) },
          });
          return Response.json({ success: true });
        },
        true,
      ),
    GET_SESSIONS: (request: Request) =>
      handle(request, async () => {
        await current(request);
        const session = await adapter.api.getSession({ headers: request.headers });
        if (!session) throw new ProfileError(401);
        const rows = await adapter.api.listSessions({ headers: request.headers }).catch((error) => {
          if (
            error instanceof APIError &&
            error.statusCode === 403 &&
            error.body?.code === "SESSION_NOT_FRESH"
          ) {
            return null;
          }
          throw error;
        });
        if (rows === null) {
          return Response.json({ sessions: [], reauthenticationRequired: true });
        }
        const sessions: ProfileSession[] = rows.map((row) => ({
          id: String(row.id),
          current: String(row.id) === String(session.session.id),
          device: row.userAgent ?? null,
          ipAddress: row.ipAddress ?? null,
          createdAt: iso(row.createdAt),
          lastActiveAt: iso(row.updatedAt),
        }));
        return Response.json({ sessions });
      }),
    DELETE_OTHER_SESSIONS: (request: Request) =>
      handle(
        request,
        async () => {
          await current(request);
          await adapter.api.revokeOtherSessions({ headers: request.headers });
          return Response.json({ success: true });
        },
        true,
      ),
    DELETE_SESSION: (request: Request, id: string) =>
      handle(
        request,
        async () => {
          await current(request);
          const sessions = await adapter.api.listSessions({ headers: request.headers });
          const row = sessions.find((session) => String(session.id) === id);
          if (!row) throw new ProfileError(404);
          await adapter.api.revokeSession({ headers: request.headers, body: { token: row.token } });
          return new Response(null, { status: 204 });
        },
        true,
      ),
  };
}
