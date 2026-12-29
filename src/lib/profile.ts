/** FinApp bindings for the shared profile transport. */
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { insertReturning } from "@/db/helpers";
import { FALLBACK_LOCALE } from "@/i18n/core";
import { auth } from "@/lib/auth";
import { createAvatarStore } from "@/lib/avatar-store";
import { affectedRows } from "@/lib/db-result";
import { env, oidcEnabled, oidcProviderName } from "@/lib/env";
import { getReqLang, getSupportedLocales } from "@/lib/i18n-server";
import { hasPasswordCredential } from "@/lib/password-credential";
import { createProfileApi } from "@/lib/profile-api";
import { createProfileAuthApi, type ProfileAuthApi } from "@/lib/profile-auth-api";
import { createProfileKeyApi } from "@/lib/profile-key-api";
import { rejectUntrustedMutation } from "@/lib/server/mutation-origin";
import { jsonError, storageNow } from "@/lib/session";

const users = schema.users;
const keys = schema.apiTokens;

export const avatarStore = createAvatarStore(() => {
  const sqlite = !/^(postgres|postgresql|mysql):/.test(env.DATABASE_URL);
  const fallback = sqlite
    ? path.dirname(path.resolve(env.DATABASE_URL.replace(/^file:/, "")))
    : path.resolve("data");
  return path.join(env.DATA_DIR || fallback, "avatars");
});

export const profileApi = createProfileApi({
  get locales() {
    return getSupportedLocales();
  },
  avatar: avatarStore,
  origin: rejectUntrustedMutation,
  hasPassword: hasPasswordCredential,
  legacyAvatarUrl: "/api/v1/users/me/avatar",
  async actor(request) {
    const session = await auth.api.getSession({ headers: request.headers });
    return session ? Number(session.user.id) : null;
  },
  async read(id) {
    const [row] = await db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        displayUsername: users.displayUsername,
        email: users.email,
        image: users.image,
        locale: users.language,
        legacy: users.avatar,
      })
      .from(users)
      .where(eq(users.id, Number(id)))
      .limit(1);
    return row ? { ...row, legacyAvatar: !!row.legacy } : null;
  },
  async update(id, input) {
    const { locale, clearLegacyAvatar, ...rest } = input;
    await db
      .update(users)
      .set({
        ...rest,
        ...(locale === undefined ? {} : { language: locale ?? FALLBACK_LOCALE }),
        ...(clearLegacyAvatar ? { avatar: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, Number(id)));
  },
  error: (request, status) =>
    jsonError(
      status === 404 ? "errors.avatar_not_found" : "errors.invalid_request",
      getReqLang(request.headers),
      status,
    ),
});

export const profileAuthApi = createProfileAuthApi({
  profile: profileApi,
  api: auth.api as unknown as ProfileAuthApi,
  providerName: oidcEnabled ? oidcProviderName : null,
  hasPassword: hasPasswordCredential,
  async twoFactorEnabled(id) {
    const [row] = await db
      .select({ enabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, Number(id)))
      .limit(1);
    return !!row?.enabled;
  },
});

export const profileKeyApi = createProfileKeyApi({
  profile: profileApi,
  token: { encoding: "hex" },
  async list(owner) {
    return db
      .select({
        id: keys.id,
        name: keys.name,
        last4: keys.last4,
        createdAt: keys.createdAt,
        lastUsedAt: keys.lastUsedAt,
      })
      .from(keys)
      .where(eq(keys.userId, Number(owner)))
      .orderBy(desc(keys.createdAt));
  },
  create(owner, record) {
    return insertReturning(
      keys,
      { ...record, userId: Number(owner), createdAt: storageNow() },
      keys.id,
    );
  },
  async remove(owner, id) {
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return false;
    const result = await db
      .delete(keys)
      .where(and(eq(keys.id, Number(id)), eq(keys.userId, Number(owner))));
    return affectedRows(result) > 0;
  },
});
