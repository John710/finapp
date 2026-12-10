# 0001. Rules for automatic categorization

Status: accepted

## Context

An imported statement arrives with a description and an amount and nothing else: `ПЯТЁРОЧКА 1234`,
`YANDEX.TAXI`, `SBERBANK ONLINE`. Categorizing each row by hand is the slowest part of keeping the
ledger honest, and it is the same decision every month. FinApp has no way to say "anything from the
supermarket is groceries" once and be done with it.

## Decision

A rule is a row of data, not code:

```
rules
  id, user_id, name
  conditions_op   "and" | "or"
  conditions      jsonb: [{ field, op, value }]
  actions         jsonb: [{ op, value }]
  priority        int      (lower runs first)
  is_active       bool
```

- **Fields**: `description`, `note`, `amount`, `date`, `account_id`.
- **Operators**: `contains`, `not_contains`, `starts_with`, `ends_with`, `equals`, `not_equals`,
  `regex`, `gt`, `gte`, `lt`, `lte`.
- **Actions**: `set_category`, `set_description`, `append_notes`, `ignore`.
- Rules are evaluated by a **pure function** (`lib/rule-engine.ts`) with no database access: it takes
  a transaction and the rules and returns the transaction with the actions applied. The API loads the
  rules, the engine decides, the caller writes.
- Rules run when a transaction is created by hand and when a batch is imported. They never run on an
  edit (a person's own change must not be overwritten).
- The first rule that sets a category wins; later rules may still append notes. `set_category` is
  skipped when a category is already set.
- Text is compared after normalization: upper case, accents stripped.
- A `regex` that matches an empty string is refused when the rule is saved.
- An action naming a category that no longer exists is skipped, never fatal: a stale id must not
  take a whole import down with it.
- **Rule packs**: a JSON file with a list of rules mapped to default category names, installed from
  the rules page. Packs ship for `ru` and `en` (and the shape allows more).
- The description a rule overwrites is kept in `original_description`, so the bank's text is not lost.

## Alternatives

- **A DSL or a query builder in the database.** More power, far harder to read back and to port.
- **Rules in code.** Cannot be edited by the person who knows the merchants.
- **Categorize on the fly in the import only.** Then a hand-made transaction never gets a category.

## Consequences

- Two jsonb columns are not validated by the database; the zod schema at the API boundary is the only
  guard, so it has to be strict.
- The engine is pure and easy to test — the unit tests are the contract.
- Rule packs are data: adding a country is adding a file, and a pack that names a category we do not
  have installs what it can and reports the rest.
