import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveUser } from "@/lib/auth-session";
import { PROFILES } from "@/lib/server/import";

/** GET /api/v1/import/profiles — the CSV bank profiles. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  return NextResponse.json(
    Object.entries(PROFILES).map(([key, value]) => ({
      key,
      name: value.name,
      delimiter: value.delimiter,
      dateFormat: value.dateFormat,
    })),
  );
}
