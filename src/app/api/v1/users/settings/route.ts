import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, isMaskedSecret, jsonError, resolveUser } from "@/lib/auth-session";
import { encrypt } from "@/lib/crypto";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { errorBody } from "@/lib/i18n-server";
import { shoutrrrTargetsValid } from "@/lib/server/notify-types";

interface SettingsBody {
  language?: string;
  base_currency?: string;
  coingecko_api_key?: string | null;
  shoutrrr_url?: string | null;
  avatar?: string | null;
}

/** Partial profile settings update (only the sent fields change). */
export async function PATCH(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const body = (await request.json().catch(() => ({}))) as SettingsBody;

  try {
    const patch: Partial<typeof schema.users.$inferInsert> = {};
    if (body.language !== undefined) patch.language = body.language;
    if (body.base_currency !== undefined) patch.baseCurrency = body.base_currency;
    // The avatar is a raster-image data URL (or null to remove). SVG is
    // rejected on purpose: stored SVG can execute script in some contexts.
    if (body.avatar !== undefined) {
      const valid =
        body.avatar === null ||
        (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(body.avatar) &&
          body.avatar.length <= 700000);
      if (!valid) {
        return jsonError("errors.avatar_invalid", lang, 400);
      }
      patch.avatar = body.avatar;
    }
    // Masked previews sent back by the client mean "keep the stored value"
    let sawMasked = false;
    if (body.coingecko_api_key !== undefined) {
      if (isMaskedSecret(body.coingecko_api_key)) sawMasked = true;
      else patch.coingeckoApiKey = encrypt((body.coingecko_api_key || "").trim() || null);
    }
    if (body.shoutrrr_url !== undefined) {
      if (isMaskedSecret(body.shoutrrr_url)) sawMasked = true;
      else if (body.shoutrrr_url && !shoutrrrTargetsValid(body.shoutrrr_url)) {
        return jsonError("errors.invalid_request", lang, 400);
      } else patch.shoutrrrUrl = encrypt((body.shoutrrr_url || "").trim() || null);
    }
    // A form saved with its masked previews untouched changes nothing and is
    // accepted as a no-op (the settings UI sends the mask back verbatim).
    if (Object.keys(patch).length === 0 && sawMasked) {
      return NextResponse.json({ success: true });
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json(
        { success: false, ...errorBody("errors.no_fields_to_update", {}, lang) },
        { status: 400 },
      );
    }
    await db.update(schema.users).set(patch).where(eq(schema.users.id, userId));
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof Error && err.message?.includes("ENCRYPTION_KEY")) {
      return jsonError("errors.encryption_key_missing", lang, 400);
    }
    return jsonError("errors.failed_to_save_settings", lang, 500);
  }
}
