/**
 * FinApp — importing a bank statement.
 *
 * The route has two steps, and the first one never writes: **preview** parses
 * the file, validates every row against the accounts and categories on this
 * instance, and answers what would happen — how many rows would be created, how
 * many are already in the ledger, and what is wrong with the rest. **Commit**
 * parses the same file again and writes it in one transaction, with the
 * auto-categorization rules applied to each row.
 *
 * Four formats are accepted — CSV, OFX, QIF and CAMT.053 — and the shape is
 * recognized from the file's content (services/statement-formats.js), never
 * from its name.
 *
 * A row carries a content hash (account, day, amount, type, description) with a
 * unique index on it, so importing the same statement twice inserts nothing and
 * reports the duplicates. Every commit also lands in `import_log`, which is the
 * only audit trail of the ledger's bulk writes.
 */
import crypto from 'node:crypto'
import Papa from 'papaparse'
import Decimal from 'decimal.js'
import { t, getUserLang, errorBody } from '../services/i18n.js'
import { applyRules } from '../services/rule-engine.js'
import { knownTargets, loadRules } from '../services/rule-service.js'
import {
  detectFormat,
  parseStatement,
  STATEMENT_FORMATS,
} from '../services/statement-formats.js'
import { parseAmount, parseDate } from '../services/statement-amounts.js'

export { parseAmount, parseDate } from '../services/statement-amounts.js'

// Profile mappings reference literal CSV column headers produced by the bank
// (e.g. Tinkoff exports Russian headers) — these are data format identifiers,
// not translatable UI strings.
const PROFILES = {
  default: {
    name: 'Default',
    delimiter: ';',
    dateFormat: 'YYYY-MM-DD',
    mapping: {
      date: 'date',
      amount: 'amount',
      type: 'type',
      category: 'category',
      account: 'account',
      note: 'note',
      currency: 'currency',
    },
  },
  tinkoff: {
    name: 'Tinkoff',
    delimiter: ';',
    dateFormat: 'DD.MM.YYYY',
    mapping: {
      date: 'Дата операции',
      amount: 'Сумма операции',
      type: null,
      category: 'Категория',
      account: null,
      note: 'Описание',
      currency: 'Валюта операции',
    },
  },
}

export const DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD.MM.YYYY',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
]

// `prepareRows` and the other formats already produce the canonical field names,
// so they need no per-column mapping of their own.
const CANONICAL_MAPPING = {
  date: 'date',
  amount: 'amount',
  type: 'type',
  category: 'category',
  account: 'account',
  note: 'note',
  currency: 'currency',
}

// Bound the size of a single import transaction (multipart caps the file at 5MB,
// but row counts can still be huge with minified statements)
const MAX_IMPORT_ROWS = 20000
const PREVIEW_ROWS = 10
const MAX_SHOWN_WARNINGS = 100
const LOG_LIMIT = 20

function cell(row, column) {
  if (!column) return null
  const value = row[column]
  if (value === undefined || value === null) return null
  const str = String(value).trim()
  return str === '' ? null : str
}

const shown = (value) => String(value).slice(0, 40)

/**
 * Turn parsed rows into insertable transactions without touching the database:
 * every row is validated here, so a bad row is reported on its own and can never
 * abort the insert transaction.
 */
export function prepareRows(
  rows,
  { mapping, dateFormat, accounts, categories, lang, fallbackAccountId },
) {
  const accountsByName = new Map(accounts.map((a) => [a.name.toLowerCase(), a]))
  const categoriesByKey = new Map(
    categories.map((c) => [`${c.name.toLowerCase()}|${c.type}`, c]),
  )
  const stats = { created: 0, skipped: 0, uncategorized: 0, errors: [] }
  const prepared = []

  rows.forEach((row, index) => {
    // 1-based row number as the person sees it; a parser may number its own rows
    const rowNumber = Number.isInteger(row.row) ? row.row : index + 1
    const fail = (key, params = {}) =>
      stats.errors.push({
        row: rowNumber,
        error: t(`errors.${key}`, params, lang),
      })

    const dateRaw = cell(row, mapping.date)
    const amountRaw = cell(row, mapping.amount)
    if (!dateRaw || !amountRaw) {
      stats.skipped++
      return
    }

    const amount = parseAmount(amountRaw)
    if (!amount)
      return fail('import_row_bad_amount', { value: shown(amountRaw) })
    if (amount.isZero()) {
      stats.skipped++
      return
    }

    const date = parseDate(dateRaw, dateFormat)
    if (!date)
      return fail('import_row_bad_date', {
        format: dateFormat,
        value: shown(dateRaw),
      })

    let type = amount.isPositive() ? 'income' : 'expense'
    const typeRaw = cell(row, mapping.type)
    if (typeRaw) {
      const kind = typeRaw.toLowerCase()
      if (kind === 'income' || kind === 'доход') type = 'income'
      else if (kind === 'expense' || kind === 'расход') type = 'expense'
      else if (kind === 'transfer' || kind === 'перевод') type = 'transfer'
    }
    // A transfer needs a target account the file cannot name.
    if (type === 'transfer') return fail('import_row_transfer')

    const accountRaw = cell(row, mapping.account)
    let account
    if (accountRaw) {
      account = accountsByName.get(accountRaw.toLowerCase())
      // Booking a named account's row on some other account would be silent corruption.
      if (!account)
        return fail('import_row_unknown_account', { name: shown(accountRaw) })
    } else {
      // Deterministic fallback: the chosen account, else the oldest one.
      account = accounts.find((a) => a.id === fallbackAccountId) ?? accounts[0]
    }
    if (!account) return fail('import_row_no_account')

    const currencyRaw = cell(row, mapping.currency)
    if (currencyRaw && currencyRaw.toUpperCase() !== account.currency) {
      return fail('import_row_currency_mismatch', {
        currency: shown(currencyRaw.toUpperCase()),
        account_currency: account.currency,
      })
    }

    // Categories are global: an import maps onto existing ones and never creates any.
    let categoryId = null
    const categoryRaw = cell(row, mapping.category)
    if (categoryRaw) {
      categoryId =
        categoriesByKey.get(`${categoryRaw.toLowerCase()}|${type}`)?.id ?? null
      if (categoryId === null) stats.uncategorized++
    }

    prepared.push({
      row: rowNumber,
      accountId: account.id,
      categoryId,
      amount: amount.abs().toString(),
      type,
      date,
      note: cell(row, mapping.note),
    })
  })

  return { prepared, stats }
}

/** Per-account balance deltas, summed exactly. */
export function balanceDeltas(prepared) {
  const deltas = new Map()
  for (const r of prepared) {
    const signed = new Decimal(r.amount).times(r.type === 'income' ? 1 : -1)
    deltas.set(
      r.accountId,
      (deltas.get(r.accountId) ?? new Decimal(0)).plus(signed),
    )
  }
  return deltas
}

/**
 * The identity of an imported row. It is taken from the *raw* description, before
 * a rule rewrites the note, so a rule cannot defeat the duplicate check. Two
 * coffees on the same day at the same price are one row for this purpose — the
 * bank's own id (FITID, AcctSvcrRef) is not part of the statement a person can
 * see, and an export that drops it must still dedupe.
 */
export function contentHash({ accountId, date, amount, type, note }) {
  const normalized = String(note ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  return crypto
    .createHash('sha256')
    .update([accountId, date, amount, type, normalized].join('|'))
    .digest('hex')
}

async function readUpload(request) {
  let buffer = null
  let filename = null
  let rawOptions = null
  // Fields may arrive before or after the file; a file part has to be consumed
  // before the iterator moves on.
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      const content = await part.toBuffer()
      if (part.fieldname === 'file' && buffer === null) {
        buffer = content
        filename = part.filename ?? null
      }
    } else if (part.fieldname === 'options') {
      rawOptions = part.value
    }
  }
  return { buffer, filename, rawOptions }
}

function badRequest(reply, lang, key, params = {}) {
  reply.code(400)
  return errorBody(`errors.${key}`, params, lang)
}

/** CSV: the columns are named by the file, so the mapping turns them into the canonical row. */
function parseCsv(text, { mapping, delimiter }) {
  const parsed = Papa.parse(text, {
    header: true,
    skipEmptyLines: true,
    delimiter,
  })
  const rows = parsed.data.map((raw, index) => {
    const row = { row: index + 1 }
    for (const [field, column] of Object.entries(mapping))
      row[field] = cell(raw, column)
    return row
  })
  return {
    format: 'csv',
    rows,
    issues: [],
    headers: parsed.meta.fields ?? [],
    preview: parsed.data.slice(0, 5),
  }
}

async function importRoutes(fastify) {
  fastify.get('/import/profiles', async () => {
    return Object.entries(PROFILES).map(([key, value]) => ({
      key,
      name: value.name,
      delimiter: value.delimiter,
      dateFormat: value.dateFormat,
    }))
  })

  // What was imported, when, and how it went — the answer to "where did these
  // four hundred rows come from".
  fastify.get('/import/log', async (request) => {
    const { rows } = await fastify.db.query(
      `SELECT l.id, l.format, l.filename, l.created_at, l.rows_total, l.rows_created,
              l.rows_duplicate, l.rows_skipped, l.rows_failed, a.name AS account_name
       FROM import_log l
       LEFT JOIN accounts a ON a.id = l.account_id
       WHERE l.user_id = $1
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT ${LOG_LIMIT}`,
      [request.user.userId],
    )
    return rows
  })

  /**
   * One pipeline for all four formats. `forcedPreview` is set by the preview and
   * commit routes; the older `/import/csv` route keeps honouring
   * `options.previewOnly`, so a client written before this change still gets a
   * preview when it asks for one — and, importantly, still gets the duplicate
   * check when it does not.
   */
  async function handle(request, reply, forcedPreview) {
    const userId = request.user.userId
    const lang = await getUserLang(fastify.db, userId)
    if (!request.isMultipart())
      return badRequest(reply, lang, 'no_file_uploaded')

    const { buffer, filename, rawOptions } = await readUpload(request)
    if (!buffer) return badRequest(reply, lang, 'no_file_uploaded')

    let options = {}
    try {
      options = JSON.parse(rawOptions ?? '{}')
    } catch {
      return badRequest(reply, lang, 'invalid_options_json')
    }
    if (
      typeof options !== 'object' ||
      options === null ||
      Array.isArray(options)
    ) {
      return badRequest(reply, lang, 'options_not_object')
    }

    const text = buffer.toString('utf-8')
    if (text.trim() === '') return badRequest(reply, lang, 'import_file_empty')

    const format = STATEMENT_FORMATS.includes(options.format)
      ? options.format
      : detectFormat(text)
    const profile = Object.hasOwn(PROFILES, String(options.profile))
      ? PROFILES[options.profile]
      : PROFILES.default

    // The SPA sends every mapping key, unset ones as null: those fall back to the profile.
    const mapping = { ...profile.mapping }
    if (options.mapping && typeof options.mapping === 'object') {
      for (const [key, column] of Object.entries(options.mapping)) {
        if (
          Object.hasOwn(mapping, key) &&
          typeof column === 'string' &&
          column !== ''
        )
          mapping[key] = column
      }
    }
    const delimiter =
      typeof options.delimiter === 'string' && options.delimiter
        ? options.delimiter
        : profile.delimiter
    const dateFormat =
      options.dateFormat ||
      (format === 'qif' ? 'MM/DD/YYYY' : profile.dateFormat)
    if (!DATE_FORMATS.includes(dateFormat)) {
      return badRequest(reply, lang, 'import_unsupported_date_format', {
        format: shown(dateFormat),
      })
    }

    const parsed =
      format === 'csv'
        ? parseCsv(text, { mapping, delimiter })
        : parseStatement(text, { format, dateFormat })
    if (parsed.rows.length === 0 && parsed.issues.length === 0) {
      return badRequest(reply, lang, 'import_empty_statement')
    }
    if (parsed.rows.length > MAX_IMPORT_ROWS) {
      parsed.rows = parsed.rows.slice(0, MAX_IMPORT_ROWS)
      parsed.truncated = true
    }

    // Deterministic order so the "account not specified" fallback always picks
    // the same (oldest) account instead of a random one.
    const accountsRes = await fastify.db.query(
      'SELECT id, name, currency FROM accounts WHERE user_id = $1 ORDER BY id',
      [userId],
    )
    const categoriesRes = await fastify.db.query(
      'SELECT id, name, type FROM categories',
    )
    const accounts = [...accountsRes.rows]
    const categories = categoriesRes.rows

    // Which account the rows go to. A CSV names it per row (or not at all); a
    // statement names one account for the whole file.
    let fallbackAccountId = null
    let targetAccount = null
    let createAccount = null
    if (Number.isInteger(options.accountId) && options.accountId > 0) {
      const chosen = accounts.find((a) => a.id === options.accountId)
      if (!chosen) return badRequest(reply, lang, 'import_account_not_found')
      if (format === 'csv') fallbackAccountId = chosen.id
      else targetAccount = chosen
    }
    if (format !== 'csv' && !targetAccount) {
      const fileAccount = parsed.account
      targetAccount = fileAccount
        ? (accounts.find(
            (a) => a.name.toLowerCase() === fileAccount.name.toLowerCase(),
          ) ?? null)
        : null
      if (!targetAccount) {
        if (fileAccount && options.createAccount !== false) {
          // The currency is the statement's own; without one we cannot create an account.
          createAccount = {
            name: fileAccount.name,
            currency: fileAccount.currency ?? accounts[0]?.currency ?? null,
          }
          if (!createAccount.currency)
            return badRequest(reply, lang, 'import_account_required', {
              name: shown(fileAccount.name),
            })
        } else if (fileAccount) {
          return badRequest(reply, lang, 'import_account_required', {
            name: shown(fileAccount.name),
          })
        } else {
          targetAccount = accounts[0] ?? null
          if (!targetAccount)
            return badRequest(reply, lang, 'import_row_no_account')
        }
      }
    }

    // `previewOnly: false` is an explicit commit; anything else is a preview.
    const previewOnly = forcedPreview ?? options.previewOnly !== false
    const accountName = createAccount?.name ?? targetAccount?.name ?? null

    // The preview validates against the account that would be created, without
    // creating it: id -1 can never match a row in the ledger.
    const workingAccounts = createAccount
      ? [
          ...accounts,
          {
            id: -1,
            name: createAccount.name,
            currency: createAccount.currency,
          },
        ]
      : accounts

    const rowsForPrepare = parsed.rows.map((row) => ({
      ...row,
      account: format === 'csv' ? row.account : accountName,
    }))

    const analyze = (currentAccounts) => {
      const { prepared, stats } = prepareRows(rowsForPrepare, {
        mapping: CANONICAL_MAPPING,
        dateFormat,
        accounts: currentAccounts,
        categories,
        lang,
        fallbackAccountId,
      })
      for (const row of prepared) row.hash = contentHash(row)
      return { prepared, stats }
    }

    const categoryNames = new Map(categories.map((c) => [c.id, c.name]))
    const accountNames = new Map(workingAccounts.map((a) => [a.id, a.name]))
    const total = rowsForPrepare.length + parsed.issues.length

    if (previewOnly) {
      const { prepared, stats } = analyze(workingAccounts)

      // Duplicates already in the ledger, plus the repeats inside this very file.
      const hashes = prepared.map((r) => r.hash)
      const existing = new Set()
      if (hashes.length > 0) {
        const { rows } = await fastify.db.query(
          'SELECT dedup_hash FROM transactions WHERE user_id = $1 AND dedup_hash = ANY($2::text[])',
          [userId, hashes],
        )
        for (const row of rows) existing.add(row.dedup_hash)
      }
      const seen = new Set()
      let duplicates = 0
      for (const row of prepared) {
        if (existing.has(row.hash) || seen.has(row.hash)) duplicates++
        seen.add(row.hash)
      }

      const warnings = [
        ...parsed.issues.map((issue) => ({
          row: issue.row,
          error: t(`errors.${issue.code}`, issue.params, lang),
        })),
        ...stats.errors,
      ].sort((a, b) => a.row - b.row)

      return {
        format,
        headers: parsed.headers ?? [
          'date',
          'amount',
          'type',
          'note',
          'category',
        ],
        preview: parsed.preview ?? undefined,
        account: parsed.account ?? null,
        accountId: targetAccount?.id ?? null,
        willCreateAccount: createAccount,
        total,
        valid: prepared.length,
        duplicates,
        truncated: parsed.truncated === true,
        rows: prepared.slice(0, PREVIEW_ROWS).map((row) => ({
          row: row.row,
          date: row.date,
          amount: row.amount,
          type: row.type,
          note: row.note,
          category: row.categoryId
            ? (categoryNames.get(row.categoryId) ?? null)
            : null,
          account: accountNames.get(row.accountId) ?? null,
        })),
        warnings: warnings.slice(0, MAX_SHOWN_WARNINGS),
        warningsTotal: warnings.length,
      }
    }

    // Commit. Everything below is one transaction: the account a statement
    // brings with it, the rows, the balances and the log entry.
    const client = await fastify.db.connect()
    try {
      await client.query('BEGIN')

      if (createAccount) {
        const { rows: createdAccounts } = await client.query(
          "INSERT INTO accounts (user_id, name, type, currency, balance) VALUES ($1, $2, 'other', $3, 0) RETURNING id, name, currency",
          [userId, createAccount.name, createAccount.currency],
        )
        accounts.push(createdAccounts[0])
        targetAccount = createdAccounts[0]
      }

      const { prepared, stats } = analyze(accounts)
      // A row the parser refused (a transfer, an unreadable amount) is part of the
      // result the person sees, and part of the log.
      if (parsed.issues.length > 0) {
        stats.errors = [
          ...parsed.issues.map((issue) => ({
            row: issue.row,
            error: t(`errors.${issue.code}`, issue.params, lang),
          })),
          ...stats.errors,
        ].sort((a, b) => a.row - b.row)
      }

      // Auto-categorization: the same rules a hand-made row goes through run on
      // the import too. They are loaded once for the whole file, so a 20k import
      // is still one extra query. The hash was taken above, from the raw text.
      if (prepared.length > 0) {
        const rules = await loadRules(fastify.db, userId)
        if (rules.length > 0) {
          const known = await knownTargets(fastify.db)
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
            )
            if (patch.category_id !== undefined && row.categoryId === null) {
              row.categoryId = patch.category_id
              // A rule named a category the file did not: the row is no longer uncategorized.
              if (stats.uncategorized > 0) stats.uncategorized--
            }
            if (patch.note !== undefined) row.note = patch.note
            if (patch.original_note !== undefined)
              row.originalNote = patch.original_note
            if (patch.tags !== undefined) row.tags = patch.tags
          }
        }
      }

      let created = 0
      const insertedHashes = new Set()

      if (prepared.length > 0) {
        // Bulk-insert in chunks: one multi-row INSERT per 500 rows instead of
        // 2 statements per row (a 20k import used to be 40k round trips).
        // `ON CONFLICT DO NOTHING` makes a second import of the same statement
        // write nothing; `RETURNING dedup_hash` says which rows were new, so the
        // balances move exactly once.
        const CHUNK = 500
        const plain = prepared.filter((r) => !r.tags || r.tags.length === 0)
        const tagged = prepared.filter((r) => r.tags && r.tags.length > 0)

        for (let i = 0; i < plain.length; i += CHUNK) {
          const chunk = plain.slice(i, i + CHUNK)
          const placeholders = chunk
            .map((_, j) => {
              const base = j * 9
              return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9})`
            })
            .join(', ')
          const params = chunk.flatMap((r) => [
            userId,
            r.accountId,
            r.categoryId,
            r.amount,
            r.type,
            r.date,
            r.note,
            r.originalNote ?? null,
            r.hash,
          ])
          const { rows: inserted } = await client.query(
            `INSERT INTO transactions (user_id, account_id, category_id, amount, type, date, note, original_note, dedup_hash)
             VALUES ${placeholders}
             ON CONFLICT (user_id, dedup_hash) DO NOTHING
             RETURNING dedup_hash`,
            params,
          )
          for (const row of inserted) insertedHashes.add(row.dedup_hash)
          created += inserted.length
        }
        // A row a rule tagged is written one by one: the id is needed to link the tags.
        for (const row of tagged) {
          const { rows: inserted } = await client.query(
            `INSERT INTO transactions (user_id, account_id, category_id, amount, type, date, note, original_note, dedup_hash)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (user_id, dedup_hash) DO NOTHING
             RETURNING id, dedup_hash`,
            [
              userId,
              row.accountId,
              row.categoryId,
              row.amount,
              row.type,
              row.date,
              row.note,
              row.originalNote ?? null,
              row.hash,
            ],
          )
          if (inserted.length === 0) continue
          insertedHashes.add(inserted[0].dedup_hash)
          created++
          const values = row.tags.map((_, j) => `($1, $${j + 2})`).join(',')
          await client.query(
            `INSERT INTO transaction_tags (transaction_id, tag_id) VALUES ${values}`,
            [inserted[0].id, ...row.tags],
          )
        }
        // One UPDATE per touched account, and only for rows that were really inserted.
        for (const [accountId, delta] of balanceDeltas(
          prepared.filter((r) => insertedHashes.has(r.hash)),
        )) {
          await client.query(
            'UPDATE accounts SET balance = balance + $1 WHERE id = $2 AND user_id = $3',
            [delta.toString(), accountId, userId],
          )
        }
      }
      stats.created = created
      stats.duplicates = prepared.length - created

      const { rows: log } = await client.query(
        `INSERT INTO import_log (user_id, format, filename, account_id, rows_total, rows_created, rows_duplicate, rows_skipped, rows_failed)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          userId,
          format,
          filename,
          targetAccount?.id ?? fallbackAccountId ?? null,
          total,
          created,
          stats.duplicates,
          stats.skipped,
          stats.errors.length,
        ],
      )

      await client.query('COMMIT')
      return { format, total, importId: log[0].id, stats }
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  fastify.post('/import/preview', (request, reply) =>
    handle(request, reply, true),
  )
  fastify.post('/import/commit', (request, reply) =>
    handle(request, reply, false),
  )
  // Kept for clients from before the review step: honour `previewOnly`.
  fastify.post('/import/csv', (request, reply) => handle(request, reply, null))
}

export default importRoutes
