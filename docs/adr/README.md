# Architecture decisions

Every decision that shapes FinApp is written down here once, in one page: what we decided, why, and
what it costs us. The point is not ceremony — it is that in six months "why is the import split in two
steps?" has an answer that is not a guess, and a future change knows what it is going against.

The practice is borrowed from [Securo](https://github.com/securo-finance/securo) (AGPL-3.0), whose
ADRs are the reason its rules engine, import and agents fit together so well.

## How to write one

- One file per decision: `NNNN-short-title.md`, numbered in order, never renumbered.
- A decision that changes is **superseded**, not edited: write a new ADR and mark the old one
  `Superseded by NNNN`.
- Keep it short. A page is enough: the problem, the decision, the alternatives, the price.
- Write it **before** the code, so the code has something to follow.

## The shape

```md
# NNNN. Short title

Status: proposed | accepted | superseded by NNNN

## Context

What forced a decision: the constraint, the problem, what the code looks like today.

## Decision

What we do, in the present tense, precisely enough to implement.

## Alternatives

What else was on the table and why it lost.

## Consequences

What becomes easier, what becomes harder, what we now have to maintain.
```

## Index

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-rule-engine.md) | Rules for automatic categorization | accepted |
| [0002](0002-statement-import.md) | Import of bank statements, with a review step | accepted |
| [0003](0003-goals-and-projections.md) | Goals with projections | accepted |
| [0004](0004-transfer-pairs.md) | Paired legs of a transfer | accepted |
| [0005](0005-notification-preferences.md) | Notification preferences per kind | accepted |
| [0006](0006-localization.md) | Localization: translations only in the locale files | accepted |
