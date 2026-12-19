import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-server";
import { getUserLang, isApiStatus, jsonError, resolveUser, toWebHeaders } from "@/lib/auth-session";
import { oidcEnabled, oidcProviderName } from "@/lib/env";
import { linkedAccountInfo } from "@/lib/oidc-profile";
import { hasPasswordCredential } from "@/lib/password-credential";

/**
 * GET/DELETE /api/v1/users/linked-account — the linked external (OIDC)
 * account of the caller: whether a password credential exists, and the
 * linked OIDC account id + unlinking it. Mirrors HomeHub's profile section.
 */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const accounts = (await auth.api.listUserAccounts({
    headers: toWebHeaders(request),
  })) as unknown as { id: string; providerId: string }[];
  const info = linkedAccountInfo(accounts ?? []);
  return NextResponse.json({
    has_password: await hasPasswordCredential(resolved.user.userId),
    oidc_linked: Boolean(info.oidcLinkedAccountId),
    oidc_account_id: info.oidcLinkedAccountId ?? null,
    oidc_enabled: oidcEnabled,
    provider_name: oidcEnabled ? oidcProviderName : null,
  });
}

interface UnlinkBody {
  account_id?: string;
}

/** DELETE /api/v1/users/linked-account {account_id} — unlinks the OIDC account. */
export async function DELETE(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const lang = await getUserLang(resolved.user.userId);
  if (!oidcEnabled) {
    return jsonError("errors.oidc_not_configured", lang, 503);
  }
  const body = (await request.json().catch(() => ({}))) as UnlinkBody;
  if (!body.account_id) {
    return jsonError("errors.invalid_request", lang, 400);
  }
  try {
    await auth.api.unlinkAccount({
      body: { accountId: body.account_id },
      headers: toWebHeaders(request),
    });
  } catch (err) {
    if (!isApiStatus(err, 400) && !isApiStatus(err, 401) && !isApiStatus(err, 403)) throw err;
    return jsonError("errors.invalid_request", lang, 400);
  }
  return NextResponse.json({ success: true });
}
