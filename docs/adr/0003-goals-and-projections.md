# 0003. Goals with projections

Status: accepted

## Context

A savings goal in FinApp is an account of type `goal` with a target: the card shows a bar and that is
all. It cannot say *when* the goal will be reached, it cannot be linked to the account the money
actually sits in, and it cannot express "pay this debt off by March". The number moves and nobody
knows whether it moves fast enough.

## Decision

A goal becomes its own record, and the account is one way of tracking it:

```
goals
  id, user_id, name
  target_amount, initial_amount, currency
  target_date            (nullable: a deadline, not a requirement)
  tracking_type          "manual" | "account" | "debt"
  account_id             (tracking_type = account)
  debt_id                (tracking_type = debt)
  created_at, archived_at
```

- **Progress** is `current_amount` against `target_amount`. For an `account` goal the current amount
  is the account's balance; for a `debt` goal it is what has been paid off; `manual` is typed in.
- **A projection** is computed, never stored: the average monthly movement of the last N months
  (N = 3 by default) extrapolated to the target, answered as "reached around <date>", or "not with the
  current pace" when the movement is zero or negative. The calculation is a pure function with unit
  tests; the UI shows the date and the pace it came from.
- **A history** of the goal's value per month is derived from the transactions of the linked account
  (or the debt payments), so the chart needs no extra table.
- A goal with a `target_date` shows the monthly amount still needed to make it.

## Alternatives

- **Keep goals as accounts.** No room for a deadline, a projection or a debt payoff, and a goal that
  is a *debt* cannot be an account at all.
- **Store the projection.** It would go stale on every new transaction; computing it is cheap.
- **A separate snapshot table for the history.** A table to maintain and backfill, for numbers that
  can be derived from the ledger.

## Consequences

- `tracking_type` is a small state machine with three branches; each gets its own tests (the currency
  of a debt differs from the goal's, so conversion has to be explicit).
- The existing `goal`-type accounts keep working: the migration creates a goal per such account and
  points it at the account.
- A projection is an estimate shown as one; the wording must not promise a date.
