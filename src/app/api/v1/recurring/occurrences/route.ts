import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserLang, jsonError, resolveUser } from "@/lib/auth-session";
import { errorBody } from "@/lib/i18n-server";
import { rateLimited } from "@/lib/rate-limit";
import { loadInstallmentOccurrences } from "@/lib/server/debt-payments";
import { loadOccurrenceFlags, loadVisibleRules } from "@/lib/server/recurring-rules";
import {
  mergeOccurrences,
  projectOccurrences,
  resolveProjectionWindow,
} from "@/lib/server/recurring-schedule";

/** GET /api/v1/recurring/occurrences?from=&to= — merged projection window. */
export async function GET(request: NextRequest) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);
  if (rateLimited(`recurring-occurrences:${userId}`, 30)) {
    return jsonError("errors.too_many_requests", lang, 429);
  }
  const from = request.nextUrl.searchParams.get("from") ?? "";
  const to = request.nextUrl.searchParams.get("to") ?? "";
  const window = resolveProjectionWindow(from, to);
  if (!window.ok) {
    return NextResponse.json(errorBody(`errors.${window.error}`, {}, lang), { status: 400 });
  }
  const [rules, installments] = await Promise.all([
    loadVisibleRules(userId, { orderByNextDate: false }),
    loadInstallmentOccurrences(userId, window.from, window.to),
  ]);
  const flags = await loadOccurrenceFlags(rules.map((r) => r.id as number));
  const occurrences = mergeOccurrences(
    projectOccurrences(rules, flags, window.from, window.to),
    installments,
  );
  return NextResponse.json({ from: window.from, to: window.to, occurrences });
}
