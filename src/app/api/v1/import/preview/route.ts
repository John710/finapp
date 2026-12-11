import type { NextRequest } from "next/server";
import { handleImport } from "@/lib/server/import-handler";

/** POST /api/v1/import/preview — parses and validates, never writes. */
export async function POST(request: NextRequest) {
  return handleImport(request, true);
}
