import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { avatarStore } from "@/lib/profile";
import { ProfileError } from "@/lib/profile-contract";
import { getUserLang, getUserRow, jsonError, resolveUser } from "@/lib/session";

/** The stored avatar image (a raster data URL in the users row). */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const user = await getUserRow(resolved.user.userId);
  if (!user?.avatar && user?.image?.startsWith("/api/profile/avatar/")) {
    try {
      return await avatarStore.read(
        user.id,
        user.image.slice("/api/profile/avatar/".length),
        user.image,
      );
    } catch (error) {
      if (!(error instanceof ProfileError) || error.status !== 404) throw error;
      return jsonError("errors.avatar_not_found", await getUserLang(resolved.user.userId), 404);
    }
  }
  const avatar = user?.avatar;
  const match = avatar ? avatar.match(/^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!match) {
    return jsonError("errors.avatar_not_found", await getUserLang(resolved.user.userId), 404);
  }
  const etag = crypto
    .createHash("md5")
    .update(avatar as string)
    .digest("hex");
  // no-cache = always revalidate with the ETag: an avatar change is picked
  // up immediately, unchanged avatars answer with a cheap 304.
  return new NextResponse(Buffer.from(match[2] as string, "base64"), {
    headers: {
      ETag: `"${etag}"`,
      "Cache-Control": "private, no-cache",
      "Content-Type": match[1] as string,
    },
  });
}
