import type { NextRequest } from "next/server";
import { handleImport } from "@/lib/server/import-handler";

/**
 * POST /api/v1/import/csv — kept for clients from before the review step:
 * honours `options.previewOnly`, and still dedupes when it does not preview.
 */
export async function POST(request: NextRequest) {
  return handleImport(request, null);
}
