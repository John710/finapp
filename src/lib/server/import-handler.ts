/**
 * FinApp — importing a bank statement (preview + commit).
 *
 * The route has two steps, and the first one never writes: **preview** parses
 * the file, validates every row against the accounts and categories on this
 * instance, and answers what would happen. **Commit** parses the same file
 * again and writes it, with the auto-categorization rules applied to each
 * row. Four formats are accepted — CSV, OFX, QIF and CAMT.053 — recognized
 * from the file's content, never from its name.
 *
 * A row carries a content hash with a unique index, so importing the same
 * statement twice inserts nothing and reports the duplicates. The dedupe is
 * portable: existing hashes are read first and only new rows are written
 * (the old ON CONFLICT DO NOTHING bulk insert has no MySQL equivalent).
 * Every commit also lands in `import_log`, the audit trail of bulk writes.
 */
import Decimal from "decimal.js";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { insertReturning } from "../../db/helpers.ts";
import { db } from "../../db/index.ts";
import { schema } from "../../db/schema.ts";
import { getUserLang, resolveUser, storageNow } from "../auth-session.ts";
import { errorBody, t } from "../i18n-server.ts";
import {
  balanceDeltas,
  CANONICAL_MAPPING,
  contentHash,
  DATE_FORMATS,
  PROFILES,
  type PreparedRow,
  parseCsv,
  prepareRows,
  shown,
} from "./import.ts";
import { applyRules } from "./rule-engine.ts";
import { knownTargets, loadRules } from "./rule-service.ts";
import { detectFormat, parseStatement, STATEMENT_FORMATS } from "./statement-formats.ts";

// Bound the size of a single import (multipart caps the file at 5MB, but row
// counts can still be huge with minified statements)
const MAX_IMPORT_ROWS = 20000;
const PREVIEW_ROWS = 10;
const MAX_SHOWN_WARNINGS = 100;

interface ImportOptions {
  format?: string;
  profile?: string;
  mapping?: Record<string, string>;
  delimiter?: string;
  dateFormat?: string;
  accountId?: number;
  createAccount?: boolean;
  previewOnly?: boolean;
}

function badRequest(lang: string, key: string, params: Record<string, string | number> = {}) {
  return NextResponse.json(errorBody(`errors.${key}`, params, lang), { status: 400 });
}

async function readUpload(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  if (!form) return { buffer: null, filename: null, rawOptions: null };
  const file = form.get("file");
  const buffer = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
  const filename = file instanceof File ? file.name : null;
  const optionsField = form.get("options");
  const rawOptions = typeof optionsField === "string" ? optionsField : null;
  return { buffer, filename, rawOptions };
}

export async function handleImport(request: NextRequest, forcedPreview: boolean | null) {
  const resolved = await resolveUser(request);
  if (!resolved.user) return resolved.response;
  const userId = resolved.user.userId;
  const lang = await getUserLang(userId);

  const { buffer, filename, rawOptions } = await readUpload(request);
  if (!buffer) return badRequest(lang, "no_file_uploaded");

  let options: ImportOptions = {};
  try {
    options = JSON.parse(rawOptions ?? "{}") as ImportOptions;
  } catch {
    return badRequest(lang, "invalid_options_json");
  }
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    return badRequest(lang, "options_not_object");
  }

  const text = buffer.toString("utf-8");
  if (text.trim() === "") return badRequest(lang, "import_file_empty");

  const format =
    options.format && STATEMENT_FORMATS.includes(options.format)
      ? options.format
      : detectFormat(text);
  const profile =
    options.profile && Object.hasOwn(PROFILES, String(options.profile))
      ? (PROFILES[options.profile] as (typeof PROFILES)[string])
      : PROFILES.default;

  const mapping: Record<string, string | null> = { ...(profile?.mapping ?? {}) };
  if (options.mapping && typeof options.mapping === "object") {
    for (const [key, column] of Object.entries(options.mapping)) {
      if (Object.hasOwn(mapping, key) && typeof column === "string" && column !== "") {
        mapping[key] = column;
      }
    }
  }
  const delimiter =
    typeof options.delimiter === "string" && options.delimiter
      ? options.delimiter
      : (profile?.delimiter ?? ";");
  const dateFormat =
    options.dateFormat || (format === "qif" ? "MM/DD/YYYY" : (profile?.dateFormat ?? "YYYY-MM-DD"));
  if (!DATE_FORMATS.includes(dateFormat)) {
    return badRequest(lang, "import_unsupported_date_format", { format: shown(dateFormat) });
  }

  const parsed =
    format === "csv"
      ? parseCsv(text, { mapping, delimiter })
      : parseStatement(text, { format, dateFormat });
  if (parsed.rows.length === 0 && parsed.issues.length === 0) {
    return badRequest(lang, "import_empty_statement");
  }
  let truncated = false;
  if (parsed.rows.length > MAX_IMPORT_ROWS) {
    parsed.rows = parsed.rows.slice(0, MAX_IMPORT_ROWS);
    truncated = true;
  }

  const accounts = await db
    .select({
      id: schema.accounts.id,
      name: schema.accounts.name,
      currency: schema.accounts.currency,
    })
    .from(schema.accounts)
    .where(eq(schema.accounts.userId, userId))
    .orderBy(asc(schema.accounts.id));
  const categories = await db
    .select({
      id: schema.categories.id,
      name: schema.categories.name,
      type: schema.categories.type,
    })
    .from(schema.categories);

  let fallbackAccountId: number | null = null;
  let targetAccount: (typeof accounts)[number] | null = null;
  let createAccount: { name: string; currency: string | null } | null = null;
  if (Number.isInteger(options.accountId) && (options.accountId as number) > 0) {
    const chosen = accounts.find((a) => a.id === options.accountId);
    if (!chosen) return badRequest(lang, "import_account_not_found");
    if (format === "csv") fallbackAccountId = chosen.id;
    else targetAccount = chosen;
  }
  if (format !== "csv" && !targetAccount) {
    const fileAccount = parsed.account ?? null;
    targetAccount = fileAccount
      ? (accounts.find((a) => a.name.toLowerCase() === fileAccount.name.toLowerCase()) ?? null)
      : null;
    if (!targetAccount) {
      if (fileAccount && options.createAccount !== false) {
        createAccount = {
          name: fileAccount.name,
          currency: fileAccount.currency ?? accounts[0]?.currency ?? null,
        };
        if (!createAccount.currency) {
          return badRequest(lang, "import_account_required", { name: shown(fileAccount.name) });
        }
      } else if (fileAccount) {
        return badRequest(lang, "import_account_required", { name: shown(fileAccount.name) });
      } else {
        targetAccount = accounts[0] ?? null;
        if (!targetAccount) return badRequest(lang, "import_row_no_account");
      }
    }
  }

  const previewOnly = forcedPreview ?? options.previewOnly !== false;
  const accountName = createAccount?.name ?? targetAccount?.name ?? null;

  const workingAccounts = createAccount
    ? [
        ...accounts,
        { id: -1, name: createAccount.name, currency: createAccount.currency as string },
      ]
    : accounts;

  const rowsForPrepare = parsed.rows.map((row) => ({
    ...(row as Record<string, unknown>),
    account: format === "csv" ? (row as Record<string, unknown>).account : accountName,
  }));

  const analyze = (currentAccounts: typeof accounts) => {
    const { prepared, stats } = prepareRows(rowsForPrepare, {
      mapping: CANONICAL_MAPPING,
      dateFormat,
      accounts: currentAccounts,
      categories,
      lang,
      fallbackAccountId,
    });
    for (const row of prepared) row.hash = contentHash(row);
    return { prepared, stats };
  };

  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const accountNames = new Map(workingAccounts.map((a) => [a.id, a.name]));
  const total = rowsForPrepare.length + parsed.issues.length;

  if (previewOnly) {
    const { prepared, stats } = analyze(workingAccounts);

    const hashes = prepared.map((r) => r.hash as string);
    const existing = new Set<string>();
    if (hashes.length > 0) {
      const rows = await db
        .select({ dedupHash: schema.transactions.dedupHash })
        .from(schema.transactions)
        .where(
          and(
            eq(schema.transactions.userId, userId),
            inArray(schema.transactions.dedupHash, hashes),
          ),
        );
      for (const row of rows) {
        if (row.dedupHash) existing.add(row.dedupHash);
      }
    }
    const seen = new Set<string>();
    let duplicates = 0;
    for (const row of prepared) {
      if (existing.has(row.hash as string) || seen.has(row.hash as string)) duplicates++;
      seen.add(row.hash as string);
    }

    const warnings = [
      ...parsed.issues.map((issue) => ({
        row: issue.row,
        error: t(`errors.${issue.code}`, issue.params, lang),
      })),
      ...stats.errors,
    ].sort((a, b) => a.row - b.row);

    return NextResponse.json({
      format,
      headers: parsed.headers ?? ["date", "amount", "type", "note", "category"],
      preview: parsed.preview ?? undefined,
      account: parsed.account ?? null,
      accountId: targetAccount?.id ?? null,
      willCreateAccount: createAccount,
      total,
      valid: prepared.length,
      duplicates,
      truncated,
      rows: prepared.slice(0, PREVIEW_ROWS).map((row) => ({
        row: row.row,
        date: row.date,
        amount: row.amount,
        type: row.type,
        note: row.note,
        category: row.categoryId ? (categoryNames.get(row.categoryId) ?? null) : null,
        account: accountNames.get(row.accountId) ?? null,
      })),
      warnings: warnings.slice(0, MAX_SHOWN_WARNINGS),
      warningsTotal: warnings.length,
    });
  }

  // Commit (sequential writes; dedupe is precomputed, so no transaction-wide
  // rollback is needed to stay consistent on any dialect).
  let accountsNow = [...accounts];
  if (createAccount) {
    const createdAccount = await insertReturning(
      schema.accounts,
      {
        userId,
        name: createAccount.name,
        type: "other",
        currency: createAccount.currency as string,
        balance: "0",
        createdAt: storageNow(),
        updatedAt: storageNow(),
      },
      schema.accounts.id,
    );
    accountsNow = [...accountsNow, createdAccount];
    targetAccount = createdAccount;
  }

  const { prepared, stats } = analyze(accountsNow);
  if (parsed.issues.length > 0) {
    stats.errors = [
      ...parsed.issues.map((issue) => ({
        row: issue.row,
        error: t(`errors.${issue.code}`, issue.params, lang),
      })),
      ...stats.errors,
    ].sort((a, b) => a.row - b.row);
  }

  if (prepared.length > 0) {
    const rules = await loadRules(userId);
    if (rules.length > 0) {
      const known = await knownTargets();
      for (const row of prepared) {
        const { patch } = applyRules(
          rules,
          {
            type: row.type,
            amount: row.amount,
            date: row.date,
            note: row.note,
            account_id: row.accountId,
            category_id: row.categoryId,
            tags: [],
          },
          { known },
        );
        if (patch.category_id !== undefined && row.categoryId === null) {
          row.categoryId = patch.category_id;
          if (stats.uncategorized > 0) stats.uncategorized--;
        }
        if (patch.note !== undefined) row.note = patch.note;
        if (patch.original_note !== undefined)
          row.originalNote = patch.original_note as string | null;
        if (patch.tags !== undefined) row.tags = patch.tags;
      }
    }
  }

  // Dedupe: hashes already in the ledger, plus repeats inside this file.
  const existingHashes = new Set<string>();
  if (prepared.length > 0) {
    const hashes = prepared.map((r) => r.hash as string);
    const rows = await db
      .select({ dedupHash: schema.transactions.dedupHash })
      .from(schema.transactions)
      .where(
        and(eq(schema.transactions.userId, userId), inArray(schema.transactions.dedupHash, hashes)),
      );
    for (const row of rows) {
      if (row.dedupHash) existingHashes.add(row.dedupHash);
    }
  }
  const seenHashes = new Set<string>();
  const toInsert: PreparedRow[] = [];
  for (const row of prepared) {
    const hash = row.hash as string;
    if (existingHashes.has(hash) || seenHashes.has(hash)) continue;
    seenHashes.add(hash);
    toInsert.push(row);
  }

  let created = 0;
  const plain = toInsert.filter((r) => !r.tags || r.tags.length === 0);
  const tagged = toInsert.filter((r) => r.tags && r.tags.length > 0);

  const CHUNK = 500;
  for (let i = 0; i < plain.length; i += CHUNK) {
    const chunk = plain.slice(i, i + CHUNK);
    await db.insert(schema.transactions).values(
      chunk.map((r) => ({
        userId,
        accountId: r.accountId,
        categoryId: r.categoryId,
        amount: r.amount,
        type: r.type,
        date: r.date,
        note: r.note,
        originalNote: r.originalNote ?? null,
        dedupHash: r.hash,
        createdAt: storageNow(),
        updatedAt: storageNow(),
      })),
    );
    created += chunk.length;
  }

  for (const row of tagged) {
    const inserted = await insertReturning(
      schema.transactions,
      {
        userId,
        accountId: row.accountId,
        categoryId: row.categoryId,
        amount: row.amount,
        type: row.type,
        date: row.date,
        note: row.note,
        originalNote: row.originalNote ?? null,
        dedupHash: row.hash,
        createdAt: storageNow(),
        updatedAt: storageNow(),
      },
      schema.transactions.id,
    );
    created++;
    await db
      .insert(schema.transactionTags)
      .values((row.tags as number[]).map((tagId) => ({ transactionId: inserted.id, tagId })));
  }

  for (const [accountId, delta] of balanceDeltas(toInsert)) {
    const rows = await db
      .select({ balance: schema.accounts.balance })
      .from(schema.accounts)
      .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, userId)))
      .limit(1);
    await db
      .update(schema.accounts)
      .set({
        balance: new Decimal(rows[0]?.balance ?? 0).plus(delta).toFixed(),
        updatedAt: storageNow(),
      })
      .where(and(eq(schema.accounts.id, accountId), eq(schema.accounts.userId, userId)));
  }

  const finalStats = {
    ...stats,
    created,
    duplicates: prepared.length - created,
  };

  const log = await insertReturning(
    schema.importLog,
    {
      userId,
      format,
      filename,
      accountId: targetAccount?.id ?? fallbackAccountId ?? null,
      rowsTotal: total,
      rowsCreated: created,
      rowsDuplicate: finalStats.duplicates,
      rowsSkipped: stats.skipped,
      rowsFailed: stats.errors.length,
      createdAt: storageNow(),
    },
    schema.importLog.id,
  );

  return NextResponse.json({ format, total, importId: log.id, stats: finalStats });
}
