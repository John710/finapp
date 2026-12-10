# 0004. Paired legs of a transfer

Status: accepted

## Context

A transfer between two accounts is stored as two rows: an expense on the source account and an income
on the target, joined by `transfer_to_account_id`. When a person makes one by hand FinApp writes both.
When a statement is imported, the two legs arrive **separately**, as two ordinary rows from two banks —
and each is then counted as an expense and as an income, which inflates both sides of every report.
Nothing today can say "these two rows are one movement".

## Decision

A transfer gets a pair id, and the importer tries to find pairs:

```
transactions.transfer_pair_id  uuid, nullable
```

- A pair is two rows of the same user with **the same amount**, opposite directions, dates within
  **three days** of each other, on two different accounts.
- The matcher is a pure function: it takes the candidate rows and returns the pairs it is confident
  about plus the ambiguous ones. Confidence is: equal amount, close dates, and — when both rows carry
  a note — a normalized note that matches.
- **Nothing is paired silently.** A confident pair is offered in the review step of the import and
  can be undone from the transaction list; an ambiguous pair is only suggested.
- A paired leg is **excluded from income and expense** totals (it still moves the account's balance),
  which is what the transfer category already means today.
- `ignore` actions of a rule are not applied to a paired leg: money must leave one account and arrive
  in the other, and a hidden leg would break the balance.

## Alternatives

- **Pair on import only, without storing the pair.** The report cannot then tell a paired row from a
  hand-made one, and a person could not undo a wrong pairing.
- **Require an exact date match.** Real statements settle a transfer a day or two later.
- **Auto-pair without asking.** A wrong pair silently hides two real movements from the reports.

## Consequences

- A new nullable column and an index on it; existing transfers keep their `transfer_to_account_id`
  and are migrated into pairs where both legs are found.
- The matcher is heuristic, so the review step is where it earns its keep; every pair it makes must
  be visible and undoable.
- Reports and the dashboard have one more condition to respect ("not a paired leg"), in every place
  they sum income and expense.
