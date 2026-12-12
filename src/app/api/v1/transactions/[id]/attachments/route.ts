import { and, asc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, parseIdParam, resolveUser } from "@/lib/auth-session";
import { insertReturning } from "@/lib/db/helpers";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { rasterContentType } from "@/lib/server/image-content";

const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;
const ALLOWED_MIME = [/^image\/(png|jpe?g|webp|gif)$/, /^application\/pdf$/, /^text\/plain$/];

/** POST /api/v1/transactions/:id/attachments (multipart, one file). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  const transactionId = parseIdParam((await params).id);
  if (transactionId === null) return jsonError("errors.invalid_request", lang, 400);

  const txRows = await db
    .select({ id: schema.transactions.id })
    .from(schema.transactions)
    .where(and(eq(schema.transactions.id, transactionId), eq(schema.transactions.userId, userId)))
    .limit(1);
  if (txRows.length === 0) {
    return jsonError("errors.transaction_not_found", lang, 404);
  }

  // Refuse an oversized body before it is buffered: the declared length plus a
  // allowance for the multipart framing around the file itself.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_ATTACHMENT_SIZE + 1024 * 1024) {
    return jsonError("errors.attachment_too_large", lang, 400);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return jsonError("errors.no_file_uploaded", lang, 400);
  }
  if (file.size > MAX_ATTACHMENT_SIZE) {
    return jsonError("errors.attachment_too_large", lang, 400);
  }
  const declaredMime = file.type || "application/octet-stream";
  if (!ALLOWED_MIME.some((re) => re.test(declaredMime))) {
    return jsonError("errors.attachment_invalid_type", lang, 400);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length > MAX_ATTACHMENT_SIZE) {
    return jsonError("errors.attachment_too_large", lang, 400);
  }
  // An image is stored under the type its bytes actually carry (the HomeHub
  // pattern): a declared image/png whose bytes are not PNG is refused, never
  // relabeled. Non-image types keep their declared type.
  let mime = declaredMime;
  if (declaredMime.startsWith("image/")) {
    const detected = rasterContentType(buffer);
    if (detected === null) {
      return jsonError("errors.attachment_invalid_type", lang, 400);
    }
    mime = detected;
  }

  const created = await insertReturning(
    schema.attachments,
    {
      userId,
      transactionId,
      filename: (file.name || "file").slice(0, 255),
      mime,
      size: buffer.length,
      data: buffer,
    },
    schema.attachments.id,
  );
  return NextResponse.json(
    {
      id: created.id,
      filename: created.filename,
      mime: created.mime,
      size: created.size,
      created_at: created.createdAt,
    },
    { status: 201 },
  );
}

/** GET /api/v1/transactions/:id/attachments — metadata only. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const transactionId = parseIdParam((await params).id);
  if (transactionId === null) {
    return jsonError("errors.invalid_request", await getUserLang(resolved.user.userId), 400);
  }
  const rows = await db
    .select({
      id: schema.attachments.id,
      filename: schema.attachments.filename,
      mime: schema.attachments.mime,
      size: schema.attachments.size,
      created_at: schema.attachments.createdAt,
    })
    .from(schema.attachments)
    .where(
      and(
        eq(schema.attachments.transactionId, transactionId),
        eq(schema.attachments.userId, resolved.user.userId),
      ),
    )
    .orderBy(asc(schema.attachments.createdAt));
  return NextResponse.json(rows);
}
