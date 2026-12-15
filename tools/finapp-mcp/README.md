# finapp-mcp

A local stdio MCP server for FinApp. It does not change the application: no
routes, schema or UI are touched. The server is a thin, typed wrapper over the
existing `/api/v1` HTTP API, authenticated with a personal FinApp API token.

## Why through the API

Tools never touch the database and never reimplement money logic. Balances,
transfer legs (including currency conversion), sharing/visibility checks,
auto-categorization rules and budget/goal notifications behave exactly as in
the web UI, because every call goes through the same route handlers.

## Run

Requires Node.js 20 or newer.

```sh
npm install
npm test
FINAPP_URL=https://your-finapp-origin FINAPP_TOKEN=<64 hex chars> npm start
```

- `FINAPP_URL` — FinApp origin, e.g. `https://finapp.example.com`.
- `FINAPP_TOKEN` — personal API token created in FinApp → Settings → API
  tokens. `FINAPP_API_TOKEN` is accepted as an alias.
- `FINAPP_TIMEOUT_MS` — optional request timeout, default 30000.

The token can read and write finance data, but the FinApp API already forbids
tokens on credential-management routes (token administration, 2FA, password
change, sharing grants). Treat the token as a finance-write credential: keep
it out of git, and revoke it in Settings if it leaks.

### MCP client configuration (generic stdio JSON)

```json
{
  "mcpServers": {
    "finapp": {
      "command": "node",
      "args": ["<path-to-finapp>/tools/finapp-mcp/src/index.mjs"],
      "env": {
        "FINAPP_URL": "https://your-finapp-origin",
        "FINAPP_TOKEN": "<64 hex chars>"
      }
    }
  }
}
```

Adapt the shape to your client (OpenCode, Claude Desktop/Code, …). Then ask
the assistant things like: "record an expense of 1250.50 for groceries on the
Card account today" or "transfer 10000 from Card to Cash".

## Tools

Read-only (`readOnlyHint`):

- `finapp_me`, `list_accounts`, `list_categories`, `list_tags`
- `list_transactions` (filters; `account_name`/`category_name` are resolved),
  `get_transaction`, `spending_summary`
- `get_card_terms`, `list_card_statements` (credit card terms and bank
  statement snapshots)
- `get_card_debt` (debt snapshot: statement anchor plus posted movements,
  pending holds, available limit, next due payment, interest estimate),
  `reconcile_card_statement`, `list_debts`, `get_loan_terms`,
  `list_loan_schedule` (stored schedule or generated projection)

Additive (not idempotent — check before retrying a doubtful create):

- `create_account`, `create_category`, `create_tag`
- `create_transaction`, `transfer_between_accounts`, `create_split_transaction`
  (all accept `operation_kind`, `posting_date`, `posting_status`; pending is
  a hold that does not move the balance yet)
- `create_card_statement` (periods must not overlap; the API rejects conflicts)

Edits and destructive operations (`destructiveHint`, so clients can ask):

- `update_account`
- `update_category`, `update_tag` (the API replaces whole rows; the tool
  merges the patch over the current row)
- `update_transaction` (same merge-over-current strategy; the API rewrites
  balances and transfer legs), `delete_transaction`
- `set_card_terms` (upsert replacing the whole terms row), `update_card_statement`
- `set_loan_terms`, `generate_loan_schedule` (preview or store annuity /
  differentiated rows), `early_repay_loan` (preview or apply; settled
  interest is deducted before principal)
- `delete_account`, `delete_category`, `delete_tag` (category/tag deletion is
  admin-only in the API and will surface a 403 for regular users)
- `delete_card_terms`, `delete_card_statement`, `delete_loan_terms`

Conventions shared with future suite MCP servers: amounts are validated
decimal strings (never floats), dates are `YYYY-MM-DD`, names resolve to ids
inside the tool with the available names listed on failure, creates report the
balance after the operation, and results carry both human text and
`structuredContent`.

Known limits:

- There is no API `GET /transactions/:id`, so `get_transaction`,
  `update_transaction` and `delete_transaction` page through the transaction
  list (up to 5000 rows) to find the row.
- Split parents/children and paired transfer legs cannot be edited or deleted
  individually — the API rejects those; edit the parent/transfer instead.
- Budgets, goals and recurring rules are planned as a second tool set,
  using the same client/conventions.
- Credit cards: terms, statement snapshots, the debt snapshot (statement
  anchor plus posted movements, pending holds, available limit), grace and
  interest estimates, and statement reconciliation are implemented. Card
  balances still mirror what the bank app shows (available funds / current
  balance); statement closing debt is the bank's number, and payment
  deadlines are recorded on statements, not as transactions in advance
  (that would distort balances). The interest estimate is only as good as
  the stored contract terms and the entered statements.

## Template for familee (and later embedding)

Copy this folder's structure, not its FinApp specifics:

1. `src/client.mjs` — replace with a client for the target API: same shape
   (`request`, typed methods, `*ApiError` with status/code/message), its own
   env names and token format. In familee the API-key auth currently covers
   only the birthdays integration; extend the session helper to accept the
   key on tree routes (services already enforce access).
2. `src/tools.mjs` — re-register tools per domain with the same conventions
   above (annotations, name→id resolution, text + structured results,
   isError results instead of crashes).
3. `src/index.mjs` — keep as the stdio entrypoint; logs go to stderr only.

Embedding into the web app later is a transport swap, not a rewrite: the same
tool registration (`registerFinappTools(server, client)`) is mounted on a
stateless Streamable HTTP transport inside the Next app
(`WebStandardStreamableHTTPServerTransport` with no session id, one server per
request), and the client implementation changes from Bearer-token fetch to the
logged-in user's session actor. A future in-app assistant chat can then call
the same tool handlers server-side, with explicit user confirmation before
write tools.
