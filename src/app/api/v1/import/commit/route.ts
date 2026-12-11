import type { NextRequest } from "next/server";
import { handleImport } from "@/lib/server/import-handler";

/** POST /api/v1/import/commit — parses again and writes. */
export async function POST(request: NextRequest) {
  return handleImport(request, false);
}
