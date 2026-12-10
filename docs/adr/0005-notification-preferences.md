# 0005. Notification preferences per kind

Status: accepted

## Context

FinApp sends notifications (web push, Shoutrrr, the in-app bell): a budget is nearly spent, a debt
payment is due, a subscription is charged tomorrow, a recurring rule failed. Every one of them is
sent to everybody, always. A person who does not care about subscriptions cannot say so, and turns
the whole channel off instead — losing the debt reminders they did want.

## Decision

A preference per person and per kind, stored as one row:

```
notification_preferences
  id, user_id
  kind          text   ("budget" | "debt" | "recurring" | "goal" | ...)
  in_app        bool
  push          bool
  shoutrrr      bool
  updated_at
  unique (user_id, kind)
```

- **A missing row means the default**: everything on for the kinds that exist today, so an existing
  account keeps behaving exactly as before.
- The scheduler asks the preference table once per run and skips the (kind, channel) pairs that are
  off. The check lives in **one place** — the dispatcher — not in each scheduler.
- The kinds are a constant list in code (`NOTIFICATION_KINDS`), so the settings page, the dispatcher
  and the tests agree; a kind the code no longer knows is ignored, not fatal.
- The settings page shows a row per kind with three switches (in the app, push, Shoutrrr), disabled
  when that channel is not configured at all.

## Alternatives

- **A JSON blob of preferences on the user.** No unique constraint, no queryable default, and a
  migration later would have to parse every blob.
- **Per-channel on/off only.** The complaint is "not about this kind", not "not by push".
- **Turning kinds off globally per instance.** A household shares one instance but not one opinion.

## Consequences

- One more table, and a default rule that must be written down (a missing row = on).
- Every new notification kind must be added to the constant list, or it will be sent unconditionally —
  a test asserts that every kind the schedulers use is in the list.
