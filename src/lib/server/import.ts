/**
 * FinApp — importing a bank statement: the pure row preparation shared by
 * the preview and commit handlers. Every row is validated here, so a bad
 * row is reported on its own and can never abort the write.
 */
import crypto from "node:crypto";
import Decimal from "decimal.js";
import Papa from "papaparse";
import { t } from "../i18n-server.ts";
import { parseAmount, parseDate } from "./statement-amounts.ts";
import type { ParsedStatement, StatementRow } from "./statement-formats.ts";

// Profile mappings reference literal CSV column headers produced by the bank
// (e.g. Tinkoff exports Russian headers) — these are data format identifiers,
// not translatable UI strings.
export const PROFILES: Record<
  string,
  {
    name: string;
    delimiter: string;
    dateFormat: string;
    mapping: Record<string, string | null>;
  }
> = {
  default: {
    name: "Default",
    delimiter: ";",
    dateFormat: "YYYY-MM-DD",
    mapping: {
      date: "date",
      amount: "amount",
      type: "type",
      category: "category",
      account: "account",
      note: "note",
      currency: "currency",
    },
  },
  tinkoff: {
    name: "Tinkoff",
    delimiter: ";",
    dateFormat: "DD.MM.YYYY",
    mapping: {
      date: "Дата операции",
      amount: "Сумма операции",
      type: null,
      category: "Категория",
      account: null,
      note: "Описание",
      currency: "Валюта операции",
    },
  },
};

export const DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"];

// `prepareRows` and the other formats already produce the canonical field names,
// so they need no per-column mapping of their own.
export const CANONICAL_MAPPING: Record<string, string> = {
  date: "date",
  amount: "amount",
  type: "type",
  category: "category",
  account: "account",
  note: "note",
  currency: "currency",
};

export function cell(
  row: Record<string, unknown>,
  column: string | null | undefined,
): string | null {
  if (!column) return null;
  const value = row[column];
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  return str === "" ? null : str;
}

export const shown = (value: unknown): string => String(value ?? "").slice(0, 40);

export interface ImportAccount {
  id: number;
  name: string;
  currency: string;
}

export interface ImportCategory {
  id: number;
  name: string;
  type: string;
}

export interface PreparedRow {
  row: number;
  accountId: number;
  categoryId: number | null;
  amount: string;
  type: string;
  date: string;
  note: string | null;
  originalNote?: string | null;
  tags?: number[];
  hash?: string;
}

/**
 * Turn parsed rows into insertable transactions without touching the
 * database: every row is validated here, so a bad row is reported on its
 * own and can never abort the insert.
 */
export function prepareRows(
  rows: Record<string, unknown>[],
  opts: {
    mapping: Record<string, string | null>;
    dateFormat: string;
    accounts: ImportAccount[];
    categories: ImportCategory[];
    lang: string;
    fallbackAccountId: number | null;
  },
) {
  const { mapping, dateFormat, accounts, categories, lang, fallbackAccountId } = opts;
  const accountsByName = new Map(accounts.map((a) => [a.name.toLowerCase(), a]));
  const categoriesByKey = new Map(categories.map((c) => [`${c.name.toLowerCase()}|${c.type}`, c]));
  const stats: {
    created: number;
    skipped: number;
    uncategorized: number;
    errors: { row: number; error: string }[];
  } = {
    created: 0,
    skipped: 0,
    uncategorized: 0,
    errors: [],
  };
  const prepared: PreparedRow[] = [];

  rows.forEach((row, index) => {
    const rowNumber = Number.isInteger(row.row) ? (row.row as number) : index + 1;
    const fail = (key: string, params: Record<string, string | number> = {}): void => {
      stats.errors.push({
        row: rowNumber,
        error: t(`errors.${key}`, params, lang),
      });
    };

    const dateRaw = cell(row, mapping.date);
    const amountRaw = cell(row, mapping.amount);
    if (!dateRaw || !amountRaw) {
      stats.skipped++;
      return;
    }

    const amount = parseAmount(amountRaw);
    if (!amount) {
      fail("import_row_bad_amount", { value: shown(amountRaw) });
      return;
    }
    if (amount.isZero()) {
      stats.skipped++;
      return;
    }

    const date = parseDate(dateRaw, dateFormat);
    if (!date) {
      fail("import_row_bad_date", { format: dateFormat, value: shown(dateRaw) });
      return;
    }

    let type = amount.isPositive() ? "income" : "expense";
    const typeRaw = cell(row, mapping.type);
    if (typeRaw) {
      const kind = typeRaw.toLowerCase();
      if (kind === "income" || kind === "доход") type = "income";
      else if (kind === "expense" || kind === "расход") type = "expense";
      else if (kind === "transfer" || kind === "перевод") type = "transfer";
    }
    if (type === "transfer") {
      fail("import_row_transfer");
      return;
    }

    const accountRaw = cell(row, mapping.account);
    let account: ImportAccount | undefined;
    if (accountRaw) {
      account = accountsByName.get(accountRaw.toLowerCase());
      if (!account) {
        fail("import_row_unknown_account", { name: shown(accountRaw) });
        return;
      }
    } else {
      account = accounts.find((a) => a.id === fallbackAccountId) ?? accounts[0];
    }
    if (!account) {
      fail("import_row_no_account");
      return;
    }

    const currencyRaw = cell(row, mapping.currency);
    if (currencyRaw && currencyRaw.toUpperCase() !== account.currency) {
      fail("import_row_currency_mismatch", {
        currency: shown(currencyRaw.toUpperCase()),
        account_currency: account.currency,
      });
      return;
    }

    // Categories are global: an import maps onto existing ones and never creates any.
    let categoryId: number | null = null;
    const categoryRaw = cell(row, mapping.category);
    if (categoryRaw) {
      categoryId = categoriesByKey.get(`${categoryRaw.toLowerCase()}|${type}`)?.id ?? null;
      if (categoryId === null) stats.uncategorized++;
    }

    prepared.push({
      row: rowNumber,
      accountId: account.id,
      categoryId,
      amount: amount.abs().toString(),
      type,
      date,
      note: cell(row, mapping.note),
    });
  });

  return { prepared, stats };
}

/** Per-account balance deltas, summed exactly. */
export function balanceDeltas(prepared: PreparedRow[]): Map<number, Decimal> {
  const deltas = new Map<number, Decimal>();
  for (const r of prepared) {
    const signed = new Decimal(r.amount).times(r.type === "income" ? 1 : -1);
    deltas.set(r.accountId, (deltas.get(r.accountId) ?? new Decimal(0)).plus(signed));
  }
  return deltas;
}

/**
 * The identity of an imported row. It is taken from the *raw* description,
 * before a rule rewrites the note, so a rule cannot defeat the duplicate
 * check. Two coffees on the same day at the same price are one row for this
 * purpose — the bank's own id (FITID, AcctSvcrRef) is not part of the
 * statement a person can see, and an export that drops it must still dedupe.
 */
export function contentHash(row: {
  accountId: number;
  date: string;
  amount: string;
  type: string;
  note: string | null;
}): string {
  const normalized = String(row.note ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return crypto
    .createHash("sha256")
    .update([row.accountId, row.date, row.amount, row.type, normalized].join("|"))
    .digest("hex");
}

/** CSV: the columns are named by the file, so the mapping turns them into the canonical row. */
export function parseCsv(
  text: string,
  opts: { mapping: Record<string, string | null>; delimiter: string },
): ParsedStatement {
  const parsed = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    skipEmptyLines: true,
    delimiter: opts.delimiter,
  });
  const rows = parsed.data.map((raw, index) => {
    const row: Record<string, unknown> = { row: index + 1 };
    for (const [field, column] of Object.entries(opts.mapping)) {
      row[field] = cell(raw, column);
    }
    return row as unknown as StatementRow;
  });
  return {
    format: "csv",
    rows,
    issues: [],
    account: null,
    headers: parsed.meta.fields ?? [],
    preview: parsed.data.slice(0, 5),
  };
}
