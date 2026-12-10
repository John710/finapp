# 0002. Import of bank statements, with a review step

Status: accepted

## Context

FinApp imports CSV, and only CSV: a person exports a file from their bank, guesses the delimiter and
the date format, and hopes. Most banks hand out **OFX** (and older ones **QIF**; European ones
**CAMT.053**), which carry the account, the currency and the transaction type already — everything a
CSV makes us ask for. And nothing stops the same file from being imported twice: there is no record
of what was imported and no duplicate check.

## Decision

The import takes four formats — `csv`, `ofx`, `qif`, `camt` — detected from the file's content, not
from its name. The flow has two steps:

1. **Parse and review.** The file is parsed into rows and answered as a *preview*: the rows, the
   warnings (a row without a date, an amount we could not read), and what the parser guessed (account,
   currency, date format). Nothing is written.
2. **Commit.** The confirmed rows are written in one transaction, with the rules applied to each row.

- **Every row gets a content hash** (account, date, amount, description, type) and a unique index on
  it, so importing the same statement twice inserts nothing and reports the duplicates instead.
- **An import log** records who imported what, when, how many rows were written, how many were
  skipped as duplicates and how many failed — the answer to "where did these 400 rows come from".
- OFX and CAMT carry the account id, so an unknown account offers to create one during the review.
- The parser never throws on a single bad row: it collects it as a warning.

## Alternatives

- **A library per format.** `ofxparse` in Python is battle-tested, but there is no maintained
  equivalent for Node, and a parser we cannot read is worse than one we can.
- **CSV with a mapping UI only.** Still the slowest path for the common case.
- **Import straight into the ledger.** One bad file then takes an afternoon to unpick.

## Consequences

- Three parsers to maintain (OFX and QIF are XML/SGML-ish text, CAMT is XML): each gets unit tests
  over a trimmed real file, which live in the repository.
- The duplicate hash is computed from the *raw* description, before rules rewrite it, so a rule that
  changes the description does not defeat the check.
- The import log grows; it is small, and it is the only audit trail of the ledger's bulk writes.
