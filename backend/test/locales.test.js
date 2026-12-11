// FinApp backend — the translation catalogues must stay in step.
//
// Every human-readable string lives in backend/locales/*.json. The files must
// have exactly the same keys and no empty values, so a language never shows a
// blank label; the languages are discovered from the folder, like the
// check-messages scripts of familee and HomeHub. Run by `npm test` (vitest).
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const localesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'locales')
const locales = readdirSync(localesDir)
  .filter(file => file.endsWith('.json'))
  .map(file => file.slice(0, -'.json'.length))
  .sort()

function flatten(node, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object') flatten(value, full, out)
    else out[full] = value
  }
  return out
}

const catalogues = Object.fromEntries(
  locales.map(locale => [
    locale,
    flatten(JSON.parse(readFileSync(join(localesDir, `${locale}.json`), 'utf8')))
  ])
)

describe('backend locales', () => {
  it('ships at least the base and Russian catalogues', () => {
    expect(locales).toContain('en')
    expect(locales).toContain('ru')
  })

  it('has identical keys in every language', () => {
    const [base, ...others] = locales
    for (const locale of others) {
      expect(Object.keys(catalogues[locale]).sort()).toEqual(
        Object.keys(catalogues[base]).sort()
      )
    }
  })

  it('has no empty or non-text values', () => {
    for (const locale of locales) {
      for (const [key, value] of Object.entries(catalogues[locale])) {
        expect(typeof value === 'string' && value.trim() !== '', `${locale}: "${key}"`).toBe(true)
      }
    }
  })
})
