/**
 * FinApp — bank statement formats: OFX, QIF and CAMT.053.
 *
 * A bank hands out one of three shapes, and each carries what a CSV makes the
 * person type in again: the account, the currency and the sign of the amount.
 *
 * - **OFX** (1.x SGML and 2.x XML) is a list of `<STMTTRN>` blocks; tags are
 *   not necessarily closed, so the parser reads `<TAG>value` up to the next `<`.
 * - **QIF** is line-based: a line's first character is the field name, `^` ends
 *   a record. Credit-card sections sign amounts the other way round.
 * - **CAMT.053** is ISO 20022 XML: an `<Ntry>` carries a positive `<Amt>` and a
 *   `<CdtDbtInd>` that says whether it is money in or out.
 *
 * Everything here is pure: a defect becomes `{ row, code, params }` and the
 * route turns it into a sentence in the user's language. The parser never
 * throws on one bad entry, and it never touches the database.
 */
import { parseAmount, parseDate } from "./statement-amounts.ts";

export const STATEMENT_FORMATS = ["csv", "ofx", "qif", "camt"];

export interface StatementRow {
  row: number;
  date: string;
  amount: string;
  type: string;
  note: string | null;
  category?: string | null;
  currency?: string | null;
  account?: string | null;
  externalId?: string | null;
  [key: string]: unknown;
}

export interface ParseIssue {
  row: number;
  code: string;
  params: Record<string, string>;
}

export interface ParsedStatement {
  format: string;
  rows: StatementRow[];
  issues: ParseIssue[];
  account?: { name: string; currency: string | null } | null;
  headers?: string[];
  preview?: unknown[];
  truncated?: boolean;
}

// TRNTYPE values that mean "money moved to another account of the same person".
const OFX_TRANSFERS = new Set(["XFER", "TRANSFER"]);
const OFX_INCOME = new Set(["CREDIT", "DEP", "DIRECTDEP", "INT", "DIV"]);
const OFX_EXPENSE = new Set([
  "DEBIT",
  "POS",
  "ATM",
  "CHECK",
  "FEE",
  "PAYMENT",
  "DIRECTDEBIT",
  "CASH",
  "SRVCHG",
]);

/**
 * Tell the formats apart by content, never by the file name: an export called
 * `statement.csv` may well be OFX, and people rename files.
 */
export function detectFormat(text: unknown): string {
  const head = String(text ?? "").slice(0, 8192);
  if (/<OFX[\s>]/i.test(head) || /OFXHEADER:/i.test(head)) return "ofx";
  if (/<BkToCstmrStmt[\s>]/i.test(head) || /camt\.053/i.test(head)) return "camt";
  if (/^!(Type|Account|Option|Clear):/im.test(head)) return "qif";
  return "csv";
}

/** Every `<NAME>…</NAME>` (or unclosed `<NAME>` in SGML) block, in order. */
function blocks(text: string, name: string): string[] {
  const tagName = `(?:\\w+:)?${name}`;
  const re = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)(?:</${tagName}>|(?=<${tagName}(?:\\s|>))|$)`,
    "gi",
  );
  const out: string[] = [];
  for (const match of String(text).matchAll(re)) out.push(match[1] as string);
  return out;
}

/** The text of `<NAME>value` inside one block, or null. */
function tag(source: string, name: string): string | null {
  const tagName = `(?:\\w+:)?${name}`;
  const match = String(source).match(new RegExp(`<${tagName}(?:\\s[^>]*)?>\\s*([^<]*)`, "i"));
  return match ? (match[1] ?? "").trim() : null;
}

const shown = (value: unknown): string => String(value ?? "").slice(0, 40);

/**
 * OFX dates are `YYYYMMDDHHMMSS[.sss][±tz:NAME]`; the time and the zone do not
 * change the calendar day we book on, which is the one in the file.
 */
function ofxDate(raw: unknown): string | null {
  const match = String(raw ?? "")
    .trim()
    .match(/^(\d{4})(\d{2})(\d{2})/);
  if (match) return parseDate(`${match[1]}-${match[2]}-${match[3]}`);
  return parseDate(raw);
}

function joinNote(...parts: unknown[]): string | null {
  const seen: string[] = [];
  for (const part of parts) {
    const value = String(part ?? "").trim();
    if (value && !seen.includes(value)) seen.push(value);
  }
  return seen.length > 0 ? seen.join(" - ") : null;
}

/**
 * OFX: bank and credit-card statements in one file. The account id and the
 * currency are statement-level; each `<STMTTRN>` is one row.
 */
export function parseOfx(text: string): ParsedStatement {
  const issues: ParseIssue[] = [];
  const rows: StatementRow[] = [];
  const currency = tag(text, "CURDEF");
  const account = tag(text, "ACCTID");

  blocks(text, "STMTTRN").forEach((block, index) => {
    const row = index + 1;
    const date = ofxDate(tag(block, "DTPOSTED"));
    const rawAmount = tag(block, "TRNAMT");
    if (!rawAmount) {
      issues.push({ row, code: "import_row_missing_amount", params: {} });
      return;
    }
    const amount = parseAmount(rawAmount);
    if (!amount) {
      issues.push({ row, code: "import_row_bad_amount", params: { value: shown(rawAmount) } });
      return;
    }
    if (!date) {
      issues.push({
        row,
        code: "import_row_bad_date",
        params: { format: "OFX", value: shown(tag(block, "DTPOSTED") ?? "") },
      });
      return;
    }
    if (amount.isZero()) return;

    const trnType = String(tag(block, "TRNTYPE") ?? "").toUpperCase();
    if (OFX_TRANSFERS.has(trnType)) {
      issues.push({ row, code: "import_row_transfer", params: {} });
      return;
    }
    const type = OFX_INCOME.has(trnType)
      ? "income"
      : OFX_EXPENSE.has(trnType)
        ? "expense"
        : amount.isPositive()
          ? "income"
          : "expense";

    rows.push({
      row,
      date,
      amount: amount.toString(),
      type,
      note: joinNote(tag(block, "NAME"), tag(block, "MEMO")),
      category: tag(block, "CATEGORY") ?? null,
      currency,
      account,
      externalId: tag(block, "FITID"),
    });
  });

  return { format: "ofx", rows, issues, account: account ? { name: account, currency } : null };
}

/**
 * A QIF date: day-first when the separator is a dot (European exports), the
 * chosen format otherwise, and a two-digit year is read as 20xx.
 */
function qifDate(raw: unknown, dateFormat: string): string | null {
  const value = String(raw ?? "").trim();
  const short = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2})$/);
  if (short) return parseDate(`${short[1]}.${short[2]}.20${short[3]}`, dateFormat);
  if (value.includes(".")) return parseDate(value, "DD.MM.YYYY");
  return parseDate(value, dateFormat);
}

/**
 * QIF: `!Type:` starts a section, the first character of a line names the field,
 * `^` closes a record. Splits (`S`/`E`/`$`) are ignored: the record's total `T`
 * already holds the sum, so importing them as separate rows would double it.
 */
export function parseQif(
  text: string,
  { dateFormat = "MM/DD/YYYY" }: { dateFormat?: string } = {},
): ParsedStatement {
  const issues: ParseIssue[] = [];
  const rows: StatementRow[] = [];
  let section = "Bank";
  let current: Record<string, string> | null = null;
  let records = 0;

  const flush = () => {
    if (!current) return;
    const { D: dateRaw, T: amountRaw, P: payee, M: memo, L: category, N: number } = current;
    current = null;
    if (!dateRaw && !amountRaw && !payee && !memo) return;
    records += 1;
    const row = records;

    if (!amountRaw) {
      issues.push({ row, code: "import_row_missing_amount", params: {} });
      return;
    }
    const amount = parseAmount(amountRaw);
    if (!amount) {
      issues.push({ row, code: "import_row_bad_amount", params: { value: shown(amountRaw) } });
      return;
    }
    if (!dateRaw) {
      issues.push({ row, code: "import_row_missing_date", params: {} });
      return;
    }
    const date = qifDate(dateRaw, dateFormat);
    if (!date) {
      issues.push({
        row,
        code: "import_row_bad_date",
        params: { format: "QIF", value: shown(dateRaw) },
      });
      return;
    }
    if (amount.isZero()) return;
    // `L[Savings]` is a transfer to another account: no target account in the file.
    if (/^\[.*\]$/.test(String(category ?? "").trim())) {
      issues.push({ row, code: "import_row_transfer", params: {} });
      return;
    }

    // In a credit-card section a charge is positive and a payment negative, the
    // reverse of a bank section.
    const card = section === "CCard";
    const type = card
      ? amount.isPositive()
        ? "expense"
        : "income"
      : amount.isPositive()
        ? "income"
        : "expense";

    rows.push({
      row,
      date,
      amount: amount.toString(),
      type,
      note: joinNote(payee, memo) ?? joinNote(number),
      category: category ? (String(category).split(":").pop() ?? "").trim() : null,
      currency: null,
      account: null,
      externalId: null,
    });
  };

  for (const line of String(text).split(/\r?\n/)) {
    if (line.startsWith("!")) {
      const header = line.match(/^!Type:(.*)$/i);
      if (header) section = (header[1] ?? "").trim();
      continue;
    }
    if (line.trim() === "^") {
      flush();
      continue;
    }
    if (line.length === 0) continue;
    const field = line[0];
    const value = line.slice(1);
    if (field === "S" || field === "E" || field === "$") continue;
    if (!"DTPMLNC".includes(field)) continue;
    if (!current) current = {};
    // The first value of a field wins: a split record repeats `L`.
    if (current[field] === undefined) current[field] = value;
  }
  flush();
  return { format: "qif", rows, issues, account: null };
}

/** The `<Amt Ccy="…">value` of a CAMT entry. */
function camtAmount(block: string): { currency: string | null; value: string } | null {
  const match = String(block).match(/<(?:\w+:)?Amt\b([^>]*)>\s*([^<]*)/i);
  if (!match) return null;
  const currency = match[1].match(/Ccy="([^"]+)"/i);
  return { currency: currency?.[1] ?? null, value: (match[2] ?? "").trim() };
}

/** The booking date (falling back to the value date) of a CAMT entry. */
function camtDate(block: string): { raw: string | null; date: string | null } {
  for (const group of ["BookgDt", "ValDt"]) {
    const inner = blocks(block, group)[0];
    if (!inner) continue;
    const value = tag(inner, "DtTm") ?? tag(inner, "Dt");
    if (value) return { raw: value, date: parseDate(value) };
  }
  return { raw: null, date: null };
}

/**
 * CAMT.053: `<Ntry>` blocks, each positive with a `CdtDbtInd`. The account is
 * the statement's own `<Acct>`; older exports carry an IBAN, newer ones an
 * `Othr/Id`.
 */
export function parseCamt(text: string): ParsedStatement {
  const issues: ParseIssue[] = [];
  const rows: StatementRow[] = [];
  const statement = blocks(text, "Stmt")[0] ?? text;
  const acct = blocks(statement, "Acct")[0] ?? "";
  const iban = tag(acct, "IBAN");
  const other = blocks(acct, "Othr")[0];
  const account = iban ?? (other ? tag(other, "Id") : null);
  const accountCurrency = tag(acct, "Ccy");

  blocks(text, "Ntry").forEach((block, index) => {
    const row = index + 1;
    const amountNode = camtAmount(block);
    if (!amountNode || !amountNode.value) {
      issues.push({ row, code: "import_row_missing_amount", params: {} });
      return;
    }
    const amount = parseAmount(amountNode.value);
    if (!amount) {
      issues.push({
        row,
        code: "import_row_bad_amount",
        params: { value: shown(amountNode.value) },
      });
      return;
    }
    const { raw: dateRaw, date } = camtDate(block);
    if (!date) {
      issues.push({
        row,
        code: "import_row_bad_date",
        params: { format: "ISO 8601", value: shown(dateRaw ?? "") },
      });
      return;
    }
    if (amount.isZero()) return;

    const indicator = String(tag(block, "CdtDbtInd") ?? "").toUpperCase();
    if (indicator === "XFER") {
      issues.push({ row, code: "import_row_transfer", params: {} });
      return;
    }
    const type =
      indicator === "DBIT"
        ? "expense"
        : indicator === "CRDT"
          ? "income"
          : amount.isPositive()
            ? "income"
            : "expense";

    const details = blocks(block, "TxDtls")[0] ?? "";
    const note = joinNote(
      tag(block, "Ustrd"),
      tag(details, "Ustrd"),
      tag(block, "AddtlNtryInf"),
      tag(details, "AddtlTxInf"),
      tag(block, "EndToEndId"),
      tag(details, "EndToEndId"),
      tag(block, "NtryRef"),
    );

    rows.push({
      row,
      date,
      amount: amount.toString(),
      type,
      note,
      category: null,
      currency: amountNode.currency ?? accountCurrency,
      account,
      externalId: tag(block, "AcctSvcrRef"),
    });
  });

  return {
    format: "camt",
    rows,
    issues,
    account: account ? { name: account, currency: accountCurrency } : null,
  };
}

/**
 * One entry point for the three XML-ish formats. CSV is parsed by the route,
 * because it needs the column mapping.
 */
export function parseStatement(
  text: string,
  { format, dateFormat }: { format?: string; dateFormat?: string } = {},
): ParsedStatement {
  const chosen =
    typeof format === "string" && STATEMENT_FORMATS.includes(format) ? format : detectFormat(text);
  if (chosen === "ofx") return parseOfx(text);
  if (chosen === "qif") return parseQif(text, { dateFormat });
  if (chosen === "camt") return parseCamt(text);
  return { format: "csv", rows: [], issues: [], account: null };
}
