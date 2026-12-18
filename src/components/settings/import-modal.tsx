"use client";

/**
 * FinApp web — importing a bank statement.
 *
 * The server is the only place that reads the file, and it reads it twice. The first request is a
 * preview: the format it recognized, the rows it would write, the ones that are already in the
 * ledger and the ones it cannot read — nothing is written. The second request commits exactly that
 * file again, so a tab left open overnight can never import rows nobody looked at.
 *
 * Four formats are accepted (CSV, OFX, QIF, CAMT.053) and the format is recognized from the contents:
 * the person picks a file, not a parser.
 */

import { type ChangeEvent, useCallback, useEffect, useMemo, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import type { Account } from "@/lib/accounts";
import { api } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import { useI18n } from "@/i18n/client";

/** The formats the API accepts; anything else is answered with a 400. */
const DATE_FORMATS = ["YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"];
const MAX_SHOWN_ERRORS = 100;
const MAPPING_FIELDS = [
  "date",
  "amount",
  "type",
  "category",
  "account",
  "note",
  "currency",
] as const;

type MappingField = (typeof MAPPING_FIELDS)[number];
type Mapping = Record<MappingField, string>;
type StatementFormat = "csv" | "ofx" | "qif" | "camt";

const EMPTY_MAPPING: Mapping = {
  date: "",
  amount: "",
  type: "",
  category: "",
  account: "",
  note: "",
  currency: "",
};

interface ImportProfile {
  key: string;
  name: string;
  delimiter: string;
  dateFormat: string;
}

interface PreviewRow {
  row: number;
  date: string;
  amount: string;
  type: string;
  note: string | null;
  category: string | null;
  account: string | null;
}

interface PreviewWarning {
  row: number;
  error: string;
}

interface FileAccount {
  name: string;
  currency: string | null;
}

interface Preview {
  format: StatementFormat;
  headers: string[];
  account: FileAccount | null;
  accountId: number | null;
  willCreateAccount: { name: string; currency: string } | null;
  total: number;
  valid: number;
  duplicates: number;
  truncated: boolean;
  rows: PreviewRow[];
  warnings: PreviewWarning[];
  warningsTotal: number;
}

interface ImportStats {
  created: number;
  duplicates: number;
  skipped: number;
  uncategorized: number;
  errors: PreviewWarning[];
}

interface ImportResult {
  format: StatementFormat;
  total: number;
  importId: number;
  stats: ImportStats;
}

interface ImportLogRow {
  id: number;
  format: string;
  filename: string | null;
  created_at: string;
  rows_total: number;
  rows_created: number;
  rows_duplicate: number;
  rows_skipped: number;
  rows_failed: number;
  account_name: string | null;
}

const errorMessage = (err: unknown) => (err as { message?: string })?.message;

export function ImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported?: () => void;
}) {
  const { t, locale } = useI18n();
  const toast = useToast();

  const [profiles, setProfiles] = useState<ImportProfile[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [profile, setProfile] = useState("default");
  const [delimiter, setDelimiter] = useState(";");
  const [dateFormat, setDateFormat] = useState(DATE_FORMATS[0]);
  const [mapping, setMapping] = useState<Mapping>(EMPTY_MAPPING);
  const [accountId, setAccountId] = useState("");
  const [createAccount, setCreateAccount] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [log, setLog] = useState<ImportLogRow[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadLog = useCallback(async () => {
    try {
      setLog(await api<ImportLogRow[]>("/import/log"));
    } catch {
      // The history is a convenience: an empty one is better than a failed window.
      setLog([]);
    }
  }, []);

  // A fresh window: nothing from the previous import survives, and the profiles, the accounts and
  // the history are re-read.
  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPreview(null);
    setPreviewError(null);
    setResult(null);
    setMapping(EMPTY_MAPPING);
    setAccountId("");
    setCreateAccount(true);
    void (async () => {
      try {
        const list = await api<ImportProfile[]>("/import/profiles");
        setProfiles(list);
        const fallback = list.find((item) => item.key === "default") ?? list[0];
        if (fallback) {
          setProfile(fallback.key);
          setDelimiter(fallback.delimiter);
          if (DATE_FORMATS.includes(fallback.dateFormat)) setDateFormat(fallback.dateFormat);
        }
      } catch {
        // The select keeps the default profile when the list cannot be loaded.
      }
      try {
        setAccounts(await api<Account[]>("/accounts"));
      } catch {
        setAccounts([]);
      }
      await loadLog();
    })();
  }, [open, loadLog]);

  // Every change of the controls re-runs the preview: the review must describe the options on screen.
  const optionsJson = useMemo(
    () =>
      JSON.stringify({
        profile,
        delimiter,
        dateFormat,
        mapping,
        accountId: accountId === "" ? null : Number(accountId),
        createAccount,
      }),
    [profile, delimiter, dateFormat, mapping, accountId, createAccount],
  );

  useEffect(() => {
    if (!open || !file) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewing(true);
    const body = new FormData();
    // Multipart parsers stream fields in order, so `options` must precede `file`.
    body.append("options", optionsJson);
    body.append("file", file);
    api<Preview>("/import/preview", { method: "POST", body })
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setPreviewError(null);
      })
      .catch((err: unknown) => {
        // The previous preview stays on screen so the block that caused the problem remains editable.
        if (cancelled) return;
        setPreviewError(errorMessage(err) ?? t("import.failed"));
      })
      .finally(() => {
        if (!cancelled) setPreviewing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, file, optionsJson, t]);

  function chooseProfile(key: string) {
    setProfile(key);
    const found = profiles.find((item) => item.key === key);
    if (!found) return;
    setDelimiter(found.delimiter);
    if (DATE_FORMATS.includes(found.dateFormat)) setDateFormat(found.dateFormat);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setResult(null);
    setPreviewError(null);
  }

  function updateMapping(field: MappingField, column: string) {
    setMapping((previous) => ({ ...previous, [field]: column }));
  }

  function chooseAccount(value: string) {
    setAccountId(value);
    // A chosen account replaces "create the one the file names".
    if (value !== "") setCreateAccount(false);
  }

  async function commit() {
    if (!file || importing) return;
    setImporting(true);
    const body = new FormData();
    body.append("options", optionsJson);
    body.append("file", file);
    try {
      const data = await api<ImportResult>("/import/commit", { method: "POST", body });
      setResult(data);
      toast.success(t("import.completed"));
      onImported?.();
      await loadLog();
    } catch (err) {
      toast.error(errorMessage(err) ?? t("import.failed"));
    } finally {
      setImporting(false);
    }
  }

  const ready = preview !== null && preview.valid > 0;
  const needsAccount = Boolean(preview?.account);

  return (
    <Modal open={open} title={t("import.title")} size="lg" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <FormField label={t("import.file")}>
          <input
            type="file"
            accept=".csv,.ofx,.qif,.xml"
            className="file-input w-full"
            disabled={importing}
            onChange={chooseFile}
          />
        </FormField>
        <p className="-mt-2 text-xs text-base-content/60">{t("import.file_hint")}</p>

        {preview && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="badge badge-outline badge-sm uppercase">{preview.format}</span>
            <span className="text-base-content/60">
              {t("import.ready")}: {preview.valid} / {preview.total}
            </span>
            {preview.duplicates > 0 && (
              <span className="text-warning">
                {t("import.duplicates")}: {preview.duplicates}
              </span>
            )}
            {preview.truncated && (
              <span className="text-warning">
                {t("import.truncated", { count: preview.total })}
              </span>
            )}
          </div>
        )}

        {previewError && (
          <div className="rounded-box border border-error/40 bg-error/10 p-3 text-sm">
            {previewError}
          </div>
        )}

        {preview && needsAccount && (
          <div className="flex flex-col gap-2 rounded-box border border-base-300 bg-base-100 p-3">
            <p className="text-xs text-base-content/60">
              {t("import.account_hint", { name: preview.account?.name ?? "" })}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t("import.account")}>
                <select
                  className="select w-full"
                  value={accountId}
                  onChange={(event) => chooseAccount(event.target.value)}
                >
                  <option value="">{t("import.account_auto")}</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({account.currency})
                    </option>
                  ))}
                </select>
              </FormField>
              {preview.willCreateAccount && accountId === "" && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={createAccount}
                    onChange={(event) => setCreateAccount(event.target.checked)}
                  />
                  {t("import.create_account")}
                </label>
              )}
            </div>
            {preview.willCreateAccount && accountId === "" && createAccount && (
              <p className="text-xs text-base-content/60">
                {t("import.will_create", {
                  name: preview.willCreateAccount.name,
                  currency: preview.willCreateAccount.currency,
                })}
              </p>
            )}
          </div>
        )}

        <details
          open={preview?.format === "csv"}
          className="rounded-box border border-base-300 bg-base-100 p-3"
        >
          <summary className="cursor-pointer text-sm">{t("import.csv_options")}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <FormField label={t("import.profile")}>
              <select
                className="select w-full"
                value={profile}
                onChange={(event) => chooseProfile(event.target.value)}
              >
                {profiles.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("import.delimiter")}>
              <select
                className="select w-full"
                value={delimiter}
                onChange={(event) => setDelimiter(event.target.value)}
              >
                <option value=";">;</option>
                <option value=",">,</option>
                <option value={"\t"}>{t("import.delimiter_tab")}</option>
              </select>
            </FormField>
            <FormField label={t("import.date_format")}>
              <select
                className="select w-full"
                value={dateFormat}
                onChange={(event) => setDateFormat(event.target.value)}
              >
                {DATE_FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {format}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          {preview?.format === "csv" && preview.headers.length > 0 && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {MAPPING_FIELDS.map((field) => (
                <FormField key={field} label={t(`import.fields.${field}`)}>
                  <select
                    className="select w-full"
                    value={mapping[field]}
                    onChange={(event) => updateMapping(field, event.target.value)}
                  >
                    <option value="">—</option>
                    {preview.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </FormField>
              ))}
            </div>
          )}
        </details>

        {preview && preview.warningsTotal > 0 && (
          <details open className="rounded-box border border-warning/40 bg-warning/10 p-3 text-sm">
            <summary className="cursor-pointer">
              {t("import.warnings")} ({preview.warningsTotal})
            </summary>
            <ul className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto text-xs">
              {preview.warnings.slice(0, MAX_SHOWN_ERRORS).map((warning) => (
                <li key={`${warning.row}-${warning.error}`}>
                  {t("import.row", { row: warning.row })}: {warning.error}
                </li>
              ))}
              {preview.warningsTotal > MAX_SHOWN_ERRORS && (
                <li>
                  {t("import.errors_more", { count: preview.warningsTotal - MAX_SHOWN_ERRORS })}
                </li>
              )}
            </ul>
          </details>
        )}

        {preview && preview.rows.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-base-content/60 text-sm">{t("import.preview")}</span>
            <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
              <table className="w-full text-xs">
                <thead className="bg-base-200 text-base-content/60">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">#</th>
                    <th className="px-3 py-2 text-left font-medium">{t("import.fields.date")}</th>
                    <th className="px-3 py-2 text-right font-medium">
                      {t("import.fields.amount")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">{t("import.fields.note")}</th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("import.fields.category")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-base-300">
                  {preview.rows.map((row) => (
                    <tr key={row.row}>
                      <td className="px-3 py-2 text-base-content/40">{row.row}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {formatDate(row.date, locale)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right whitespace-nowrap ${
                          row.type === "income" ? "text-success" : "text-error"
                        }`}
                      >
                        {row.type === "income" ? "+" : "−"}
                        {formatNumber(row.amount, locale)}
                      </td>
                      <td className="max-w-[18rem] truncate px-3 py-2">{row.note ?? "—"}</td>
                      <td className="px-3 py-2">{row.category ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {preview && preview.rows.length === 0 && !previewError && (
          <p className="text-sm text-base-content/60">{t("import.no_rows")}</p>
        )}

        {result && (
          <div
            className={`flex flex-col gap-1 rounded-box border p-3 text-sm ${
              result.stats.errors.length > 0
                ? "border-warning/40 bg-warning/10"
                : "border-success/40 bg-success/10"
            }`}
          >
            <p className="font-medium">
              {t("import.created")}: {result.stats.created} / {result.total}
            </p>
            {result.stats.duplicates > 0 && (
              <p className="text-base-content/70">
                {t("import.duplicates")}: {result.stats.duplicates}
              </p>
            )}
            {result.stats.skipped > 0 && (
              <p className="text-base-content/70">
                {t("import.skipped")}: {result.stats.skipped}
              </p>
            )}
            {result.stats.uncategorized > 0 && (
              <p className="text-base-content/70">
                {t("import.uncategorized")}: {result.stats.uncategorized}
              </p>
            )}
            {result.stats.errors.length > 0 && (
              <details open>
                <summary className="cursor-pointer">
                  {t("import.errors")} ({result.stats.errors.length})
                </summary>
                <ul className="mt-1 flex max-h-48 flex-col gap-1 overflow-y-auto text-xs">
                  {result.stats.errors.slice(0, MAX_SHOWN_ERRORS).map((error) => (
                    <li key={`${error.row}-${error.error}`}>
                      {t("import.row", { row: error.row })}: {error.error}
                    </li>
                  ))}
                  {result.stats.errors.length > MAX_SHOWN_ERRORS && (
                    <li>
                      {t("import.errors_more", {
                        count: result.stats.errors.length - MAX_SHOWN_ERRORS,
                      })}
                    </li>
                  )}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!file || importing || !ready}
            onClick={() => void commit()}
          >
            {importing || previewing ? t("common.loading") : t("import.import_btn")}
          </button>
        </div>

        <div className="flex flex-col gap-2 border-t border-base-300 pt-3">
          <span className="text-base-content/60 text-sm">{t("import.history")}</span>
          {log.length === 0 ? (
            <p className="text-xs text-base-content/50">{t("import.history_empty")}</p>
          ) : (
            <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
              <table className="w-full text-xs">
                <thead className="bg-base-200 text-base-content/60">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">{t("import.history_date")}</th>
                    <th className="px-3 py-2 text-left font-medium">{t("import.format")}</th>
                    <th className="px-3 py-2 text-left font-medium">{t("import.history_file")}</th>
                    <th className="px-3 py-2 text-right font-medium">{t("import.history_rows")}</th>
                    <th className="px-3 py-2 text-right font-medium">
                      {t("import.history_duplicates")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-base-300">
                  {log.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {formatDate(entry.created_at, locale)}
                      </td>
                      <td className="px-3 py-2 uppercase">{entry.format}</td>
                      <td className="max-w-[14rem] truncate px-3 py-2">
                        {entry.filename ?? entry.account_name ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {entry.rows_created} / {entry.rows_total}
                      </td>
                      <td className="px-3 py-2 text-right">{entry.rows_duplicate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
