import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { deleteReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { rasterContentType } from "@/lib/server/image-content";

/** GET /api/v1/attachments/:id — the file bytes with cache validators. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = parseIdParam((await params).id);
  if (id === null) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const rows = await db
    .select()
    .from(schema.attachments)
    .where(and(eq(schema.attachments.id, id), eq(schema.attachments.userId, resolved.user.userId)))
    .limit(1);
  const att = rows[0];
  if (!att) {
    return jsonError("errors.attachment_not_found", await getUserLang(resolved.user.userId), 404);
  }
  const data = Buffer.isBuffer(att.data) ? att.data : Buffer.from(att.data as Uint8Array);
  const etag = `"${crypto.createHash("md5").update(data).digest("hex")}"`;
  const asciiName = att.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  // Only bytes that verify as the raster type they claim may render inline
  // (the HomeHub pattern); anything else — including a legacy spoofed image —
  // downloads as opaque bytes.
  const isImage = att.mime.startsWith("image/");
  const verifiedImage = isImage && rasterContentType(data) === att.mime;
  const serveType = isImage && !verifiedImage ? "application/octet-stream" : att.mime;
  // Images and PDFs may render inline; everything else downloads. The stored type
  // is asserted with nosniff and a sandboxing CSP whatever it is, as in Familee.
  const inline = verifiedImage || att.mime === "application/pdf";
  return new NextResponse(new Uint8Array(data), {
    headers: {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      "Content-Type": serveType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
    },
  });
}

/** DELETE /api/v1/attachments/:id. */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const id = parseIdParam((await params).id);
  if (id === null) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const deleted = await deleteReturning(
    schema.attachments,
    schema.attachments.id,
    id,
    eq(schema.attachments.userId, resolved.user.userId),
  );
  if (!deleted) {
    return jsonError("errors.attachment_not_found", await getUserLang(resolved.user.userId), 404);
  }
  return new NextResponse(null, { status: 204 });
}
