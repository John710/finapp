"use client";

/**
 * FinApp web — the CSV import window.
 *
 * The server is the only place that reads the file: the browser sends it as multipart together with
 * the profile, the delimiter, the date format and the column mapping, and gets back either a
 * preview (the first rows and the headers) or the result of the import. Nothing is written until
 * the second, explicit request, so a preview can never touch the data.
 */

import { type ChangeEvent, useEffect, useState } from "react";
import { FormField } from "@/components/form-field";
import { Modal } from "@/components/modal";
import { useToast } from "@/components/providers/toast-provider";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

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

interface ImportError {
  row: number;
  error: string;
}

interface ImportStats {
  created: number;
  skipped: number;
  uncategorized: number;
  errors: ImportError[];
}

interface ImportResult {
  stats: ImportStats;
  total: number;
}

interface PreviewResult {
  preview: Record<string, string>[];
  headers: string[];
}

export function ImportCsvModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported?: () => void;
}) {
  const t = useT();
  const toast = useToast();

  const [profiles, setProfiles] = useState<ImportProfile[]>([]);
  const [profile, setProfile] = useState("default");
  const [file, setFile] = useState<File | null>(null);
  const [delimiter, setDelimiter] = useState(";");
  const [dateFormat, setDateFormat] = useState(DATE_FORMATS[0]);
  const [mapping, setMapping] = useState<Mapping>(EMPTY_MAPPING);
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<Record<string, string>[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);

  // A fresh window: nothing from the previous import survives, and the profiles are re-read.
  useEffect(() => {
    if (!open) return;
    setFile(null);
    setMapping(EMPTY_MAPPING);
    setHeaders([]);
    setPreview([]);
    setResult(null);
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
    })();
  }, [open]);

  function chooseProfile(key: string) {
    setProfile(key);
    const found = profiles.find((item) => item.key === key);
    if (!found) return;
    setDelimiter(found.delimiter);
    if (DATE_FORMATS.includes(found.dateFormat)) setDateFormat(found.dateFormat);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setHeaders([]);
    setPreview([]);
    setResult(null);
  }

  function updateMapping(field: MappingField, column: string) {
    setMapping((previous) => ({ ...previous, [field]: column }));
  }

  // Returns true when the request succeeded.
  async function upload(previewOnly: boolean) {
    if (!file || busy) return false;
    setBusy(true);
    const form = new FormData();
    // Multipart parsers stream fields in order, so `options` must precede `file`.
    form.append(
      "options",
      JSON.stringify({ profile, delimiter, dateFormat, mapping, previewOnly }),
    );
    form.append("file", file);
    try {
      const data = await api<PreviewResult | ImportResult>("/import/csv", {
        method: "POST",
        body: form,
      });
      if (previewOnly) {
        const shown = data as PreviewResult;
        setPreview(shown.preview ?? []);
        setHeaders(shown.headers ?? []);
      } else {
        setResult(data as ImportResult);
        toast.success(t("import.completed"));
        onImported?.();
      }
      return true;
    } catch (err) {
      toast.error((err as { message?: string })?.message ?? t("import.failed"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title={t("import.title")} size="lg" onClose={onClose}>
      <div className="flex flex-col gap-4">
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

        <FormField label={t("import.file")}>
          <input type="file" accept=".csv" className="file-input w-full" onChange={chooseFile} />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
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

        {headers.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {MAPPING_FIELDS.map((field) => (
              <FormField key={field} label={t(`import.fields.${field}`)}>
                <select
                  className="select w-full"
                  value={mapping[field]}
                  onChange={(event) => updateMapping(field, event.target.value)}
                >
                  <option value="">—</option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </FormField>
            ))}
          </div>
        )}

        {preview.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-base-content/60 text-sm">{t("import.preview")}</span>
            <div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
              <table className="w-full text-xs">
                <thead className="bg-base-200 text-base-content/60">
                  <tr>
                    {headers.map((header) => (
                      <th key={header} className="px-3 py-2 text-left font-medium">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-base-300">
                  {/* Preview rows carry no id; the cell values identify them well enough. */}
                  {preview.map((row) => (
                    <tr key={Object.values(row).join("|")}>
                      {headers.map((header) => (
                        <td key={header} className="px-3 py-2">
                          {row[header]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
            className="btn"
            disabled={!file || busy}
            onClick={() => void upload(true)}
          >
            {t("import.preview_btn")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!file || busy}
            onClick={() => void upload(false)}
          >
            {busy ? t("common.loading") : t("import.import_btn")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
