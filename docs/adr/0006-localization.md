# 0006. Localization: translations only in the locale files

Status: accepted

## Context

FinApp's catalogues already lived only in files (`backend/locales/*.json` for the API,
`web/src/locales/*.json` for the static export), and parity was checked. What had drifted from
the familee/HomeHub pattern: the web app hardcoded the language list and imported the two files
by name, the language names were duplicated in four components, the backend's `t()` did not fall
back per key to the base catalogue, and the backend had no parity check of its own.

## Decision

The suite-wide standard (familee is the reference), adapted to the static export:

- Every user-facing string lives in a locale JSON file and nowhere else — no translation
  dictionaries in code, no scripts that write translations.
- The web bundle discovers its languages from the files in `web/src/locales` (a webpack
  context in `web/src/lib/i18n.tsx`); adding a language is dropping in one translated file,
  with its own `locale.name`, which the pickers read through `localeName()`.
- Missing keys fall back per key to the base catalogue (`en` here) on both sides: the web
  `translate()` and the backend `t()` in `services/i18n.js`, which loads catalogues from disk
  by language code.
- Parity (identical keys, no empty values) is enforced on both sides: `npm run test:i18n` in
  the web app and a vitest suite in the backend; both discover languages from the folder.
- Historical strings already persisted in users' databases and bank-file column/type names are
  data, not UI text, and stay matched in code with a comment saying so.

## Alternatives

- Keep the explicit `ru`/`en` imports: simpler to read, but a new language then means editing
  the loader as well as adding a file — the drift this ADR removes.
- Load locale chunks lazily at runtime: the static export renders first paint from the chosen
  language, so a synchronous bundle is worth more than the bytes saved.

## Consequences

Adding a language to FinApp is now two translated files (web and backend) and nothing else.
The price is the usual one: every new string lands in both files in the same change.
