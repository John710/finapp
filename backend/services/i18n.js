import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { env } from './env.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const localesDir = join(__dirname, '..', 'locales')

const caches = new Map()

function loadLocale(lang) {
  if (caches.has(lang)) return caches.get(lang)
  try {
    const path = join(localesDir, `${lang}.json`)
    const data = JSON.parse(readFileSync(path, 'utf-8'))
    caches.set(lang, data)
    return data
  } catch {
    // fallback to en
    if (lang !== 'en') return loadLocale('en')
    return {}
  }
}

function fallbackForKey(key) {
  // Return a human-readable placeholder instead of the raw dot-separated key
  const last = key.split('.').pop()
  if (!last) return key
  return last.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** The catalogue missing keys fall back to, as in the web app and the other projects. */
const BASE_LANG = 'en'

function lookupString(locale, key) {
  let value = locale
  for (const k of key.split('.')) {
    value = value?.[k]
    if (value === undefined) return undefined
  }
  return typeof value === 'string' ? value : undefined
}

export function t(key, params = {}, lang = BASE_LANG) {
  const text =
    lookupString(loadLocale(lang), key) ??
    lookupString(loadLocale(BASE_LANG), key)
  if (text === undefined) return fallbackForKey(key)
  return text.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? `{${k}}`)
}

/** The stable machine code of a message key: "errors.invalid_credentials" -> "INVALID_CREDENTIALS". */
export function errorCode(key) {
  const tail = key.split('.').pop()
  return tail.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()
}

/** The uniform error body: a stable code plus the localized message. */
export function errorBody(key, params, lang) {
  return { error: errorCode(key), message: t(key, params, lang) }
}

export async function getUserLang(db, userId) {
  try {
    const { rows } = await db.query(
      'SELECT language FROM users WHERE id = $1',
      [userId],
    )
    return rows[0]?.language || env.DEFAULT_LANG || 'en'
  } catch {
    return env.DEFAULT_LANG || 'en'
  }
}

export function getReqLang(request) {
  return (
    request.body?.language ||
    request.headers['accept-language']?.split(',')[0]?.slice(0, 2) ||
    env.DEFAULT_LANG ||
    'en'
  )
}

/** The languages this build ships, discovered from the catalogues on disk (as the web app does). */
export function getSupportedLocales() {
  return readdirSync(localesDir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => file.slice(0, -'.json'.length))
    .sort()
}
