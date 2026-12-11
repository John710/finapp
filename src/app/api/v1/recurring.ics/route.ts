import crypto from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/auth-session";
import { loadInstallmentOccurrences } from "@/lib/server/debt-payments";
import { buildFeed } from "@/lib/server/ical";
import {
  loadOccurrenceFlags,
  loadVisibleRules,
  serverTodayText,
} from "@/lib/server/recurring-rules";
import { mergeOccurrences, projectOccurrences, shiftDays } from "@/lib/server/recurring-schedule";
import { visibleAccountIds } from "@/lib/server/visibility";
import { clientIp, rateLimited } from "@/lib/rate-limit";
import { db } from "@/lib/db/index";
import { schema } from "@/lib/db/schema";
import { getReqLang, t } from "@/lib/i18n-server";
import { storageNow } from "@/lib/auth-session";

const FEED_WINDOW_DAYS = 180;

/**
 * GET /api/v1/recurring.ics?token= — the calendar feed. The token is a
 * credential that can only ride in the URL, so the route is public and
 * rate-limited by client address (a per-token key would hand every guessed
 * token a fresh bucket). The plaintext token is never stored, only its hash.
 */
export async function GET(request: NextRequest) {
  if (rateLimited(`feed:${clientIp(request.headers)}`, 30)) {
    return jsonError("errors.too_many_requests", getReqLang(request.headers), 429);
  }
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (token.length < 16 || token.length > 64) {
    return jsonError("errors.invalid_feed_token", getReqLang(request.headers), 401);
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const rows = await db
    .select()
    .from(schema.recurringFeedTokens)
    .where(
      and(
        eq(schema.recurringFeedTokens.tokenHash, tokenHash),
        isNull(schema.recurringFeedTokens.revokedAt),
      ),
    )
    .limit(1);
  const tokenRow = rows[0];
  if (!tokenRow) {
    return jsonError("errors.invalid_feed_token", getReqLang(request.headers), 401);
  }
  void db
    .update(schema.recurringFeedTokens)
    .set({ lastUsedAt: storageNow() })
    .where(eq(schema.recurringFeedTokens.id, tokenRow.id))
    .then(
      () => {},
      () => {},
    );

  const userId = tokenRow.userId;
  const today = serverTodayText();
  const to = shiftDays(today, FEED_WINDOW_DAYS);

  const [allRules, installmentsRaw] = await Promise.all([
    loadVisibleRules(userId),
    loadInstallmentOccurrences(userId, today, to),
  ]);

  // Debt installments carry their debt's account name only when the feed
  // owner can see that account (the rule GET /debts follows).
  let installments = installmentsRaw;
  if (installments.length > 0) {
    const visible = new Set(await visibleAccountIds(userId));
    const debtIds = [...new Set(installments.map((r) => r.debt_id).filter((id): id is number => id !== undefined))];
    const debtAccounts = debtIds.length
      ? await db
          .select({ id: schema.debts.id, accountId: schema.debts.accountId })
          .from(schema.debts)
          .where(inArray(schema.debts.id, debtIds))
      : [];
    const debtAccountById = new Map(debtAccounts.map((d) => [d.id, d.accountId]));
    const visibleAccountIdsList = [...visible];
    const accountNames = visibleAccountIdsList.length
      ? await db
          .select({ id: schema.accounts.id, name: schema.accounts.name })
          .from(schema.accounts)
          .where(inArray(schema.accounts.id, visibleAccountIdsList))
      : [];
    const namesById = new Map(accountNames.map((a) => [a.id, a.name]));
    installments = installments.map((row) => {
      const accountId = row.debt_id !== undefined ? debtAccountById.get(row.debt_id) : undefined;
      return {
        ...row,
        account_name:
          accountId !== undefined && accountId !== null
            ? (namesById.get(accountId) ?? null)
            : null,
      };
    });
  }

  const rules = allRules.filter((rule) => rule.is_active);
  const flags = await loadOccurrenceFlags(rules.map((r) => r.id as number));
  const occurrences = mergeOccurrences(
    projectOccurrences(rules, flags, today, to),
    installments,
  );

  const body = buildFeed(occurrences, {
    calendarName: t("feed.calendar_name", {}, getReqLang(request.headers)),
    uidHost: "finapp",
    generatedAt: new Date().toISOString(),
  });
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
