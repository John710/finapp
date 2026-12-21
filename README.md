<div align="center">
<p align="center">
  <img src="docs/logo.svg" width="180" alt="FinApp">
</p>

<h1 align="center">FinApp</h1>
 
**A self-hosted, open-source personal finance tracker**
 
[![Docker Image](https://ghcr-badge.egpl.dev/john710/finapp/size?color=%2344cc11&tag=latest&label=image+size)](https://github.com/John710/finapp/pkgs/container/finapp)
[![GitHub release](https://img.shields.io/github/v/release/John710/finapp?color=%2344cc11)](https://github.com/John710/finapp/releases)
[![GitHub Actions](https://img.shields.io/github/actions/workflow/status/John710/finapp/docker.yml?label=build)](https://github.com/John710/finapp/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
 
[🇷🇺 Русская версия](/README.ru.md)
 
</div>
---
 ## 📸 Screenshots

<table>
  <tr>
    <td><img src="docs/images/dashboard.png" alt="Dashboard" width="300"></td>
    <td><img src="docs/images/transactions.png" alt="Transactions" width="300"></td>
    <td><img src="docs/images/accounts.png" alt="Accounts" width="300"></td>
  </tr>
  <tr>
    <td><img src="docs/images/budgets.png" alt="Budgets" width="300"></td>
    <td><img src="docs/images/debts.png" alt="Debts" width="300"></td>
    <td><img src="docs/images/recurring.png" alt="Recurring" width="300"></td>
  </tr>
  <tr>
    <td><img src="docs/images/dashboard_light.png" alt="Dashboard (light)" width="300"></td>
    <td><img src="docs/images/transactions_light.png" alt="Transactions (light)" width="300"></td>
    <td><img src="docs/images/mobile_dashboard.png" alt="Dashboard (mobile)" width="300"></td>
  </tr>
  <tr>
    <td><img src="docs/images/mobile_transactions.png" alt="Transactions (mobile)" width="300"></td>
  </tr>
</table>
---

## ✨ Features
 
### Core Functionality
- **Income and Expense Tracking** — create transactions of different types
- **Multi-Account Support** — manage multiple accounts (cash, bank, crypto, savings)
- **Categorization** — create and use categories for transactions
- **Tags** — add additional labels for flexible filtering
- **Inter-Account Transfers** — convenient transfer tracking
### Planning & Analytics
- **Budgets** — set category limits and track spending
- **Savings Goals** — goals tracked by an account balance, a debt payoff or typed in manually, with a pace-based projection of the reach date
- **Debts** — track your debts and get due date reminders; loan terms generate annuity or differentiated repayment schedules with principal/interest split and early-repayment recalculation
- **Credit Card Terms & Statements** — store a card's limit, grace period, statement/payment days and minimum-payment rule, plus per-period bank statement snapshots (opening/closing debt, interest, fees, minimum payment, due date). A local stdio MCP server in `tools/finapp-mcp` exposes accounts, transactions and these card records to MCP clients
- **Recurring Transactions** — automate recurring payments and subscriptions
- **Reports & Charts** — visualize expenses and income by category and period
### Automation
- **Rules** — say once that anything from a supermarket is Food: a rule files imported rows by the bank's own description, amount, date, account or type, and can rewrite the note or add a tag
- **Rule packs** — ready-made rule sets for Russian and international banks, installed in one click; the category names of a pack are mapped onto your own categories
### Notifications & Integrations
- **Web Push Notifications** — get browser notifications
- **Shoutrrr Integration** — send notifications to Telegram, Discord, Gotify and more
- **Smart Reminders** — automatic notifications about upcoming due dates, budget limits exceeded, etc.
- **Calendar Feed (iCal)** — subscribe to your upcoming subscription payments in any calendar app
- **HomeHub widget** — the [HomeHub](https://github.com/John710/homehub) dashboard draws its finance widget from `/integrations/summary` with a personal API token, and can add a transaction the same way
  Transactions created from HomeHub follow the same posting path as FinApp transactions and update the account balance when posted.
### Import & Export
- **Statement Import** — import a bank statement in CSV, OFX, QIF or CAMT.053; the format is recognized from the contents, you review the rows and the duplicates before anything is written, and every import is kept in a log
- **CSV Export** — save your data for backup purposes
### Security & Access
- **Multi-User Support** — every family member has their own private finances
- **Family Sharing** — share accounts, budgets, debts and recurring rules with the whole family or specific users, with view/edit permissions
- **Admin User Management** — the first user administers accounts: create members, reset passwords
- **Two-Factor Authentication** — TOTP codes from any authenticator app
- **Personal API Tokens** — bearer tokens for external clients; account security, sessions and linked identities require a browser session. Only verified tokens can bypass the mutation Origin guard on supported API routes.
- **JWT Authentication** — secure app access
- **Password Encryption** — account protection
### Localization
- **Multi-Language** — English and Russian support
- **Multi-Currency** — auto-synced exchange rates including crypto
### Interface
- **Light and dark theme** — follows the system, or pinned from the header
- **Search (Ctrl/Cmd+K)** — jump to a section, or start a new transaction
- **Skeleton screens** — a page keeps its shape while it loads, so nothing jumps
- **Release check** — the footer shows the version and announces a newer release from GitHub
---
 
## 🚀 Quick Start
 
### Requirements
- Docker & Docker Compose
### 1. Clone the repository
```bash
git clone https://github.com/John710/finapp.git
cd finapp
```
 
### 2. Configure environment
```bash
cp .env.example .env
```
 
Set `POSTGRES_PASSWORD` in `.env` — `docker compose` refuses to start while it is empty. The
auth secret and the encryption key are better set explicitly as well; left unset, the
container entrypoint generates them into the data volume on first start. Generate values with:
```bash
openssl rand -hex 16   # POSTGRES_PASSWORD
openssl rand -hex 32   # BETTER_AUTH_SECRET
openssl rand -hex 32   # ENCRYPTION_KEY
```

```env
POSTGRES_PASSWORD=<output of openssl rand -hex 16>
BETTER_AUTH_SECRET=<output of openssl rand -hex 32>
ENCRYPTION_KEY=<output of openssl rand -hex 32>
```

`ENCRYPTION_KEY` must be exactly 64 hex characters. Back it up (wherever it lives, `.env` or
the generated file in the data volume): changing or losing it makes already-stored encrypted
settings (VAPID private key, Shoutrrr URL, CoinGecko key) unreadable.

The database connection string is built automatically from `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`. To use an external Postgres server, edit the `DATABASE_URL` line under `finapp.environment` in `docker-compose.yml` (it is set there explicitly, so a `DATABASE_URL` in `.env` is not forwarded) and drop the `db` service and `depends_on`.
 
### 3. Start
```bash
docker compose up -d
```
 
Open `http://localhost:6253` and complete the initial setup.

The footer carries the version beside the GitHub mark, and it tells you when a newer release
exists. `GET /api/v1/version` asks GitHub at most once every six hours (a failed check is retried
after ten minutes), so a page never waits on the network; an instance with no way out simply shows
its version.

### HTTPS / Reverse Proxy

The application does **not** enforce HTTPS or send HSTS headers itself. For production deployments, place FinApp behind a reverse proxy (Traefik, Nginx, Caddy, etc.) and configure TLS and HSTS there. This keeps plain HTTP access working for local development without breaking the app.

Authentication and route rate limits ignore forwarded IP headers until `TRUSTED_PROXIES` lists
the reverse proxies' IP addresses or CIDR ranges. Configure only those proxies, make the origin
reachable only through them, and have them overwrite or append the real sender to `X-Forwarded-For`.
The nearest untrusted address identifies the client; an arbitrary leftmost value or `X-Real-IP`
does not. With the setting empty, requests share an `unknown` route-limit identity. Route counters
are bounded to 10,000 active identities per process and reject new identities at capacity without
evicting existing limits; expired entries are reclaimed automatically.

Example — Caddy:

```
fin.example.com {
    reverse_proxy 127.0.0.1:6253
}
```

Example — Nginx:

```nginx
server {
    listen 443 ssl;
    server_name fin.example.com;
    # ssl_certificate ...; ssl_certificate_key ...;

    location / {
        proxy_pass http://127.0.0.1:6253;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> ⚠️ **Change the default `POSTGRES_PASSWORD`** (and `POSTGRES_USER`/`POSTGRES_DB`) if the PostgreSQL port is reachable from other machines, or if the `db` container is shared. The bundled defaults are for local use only.

### Backups

The database holds all your data — back it up regularly. The included compose file stores it in the `finapp_db_data` volume.

```bash
# Backup (adjust the container name if yours differs)
docker exec finapp-db pg_dump -U finapp -d finapp > finapp_$(date +%F).sql

# Restore
cat finapp_2026-01-01.sql | docker exec -i finapp-db psql -U finapp -d finapp
```

A daily cron example: `0 3 * * * docker exec finapp-db pg_dump -U finapp -d finapp | gzip > /backups/finapp_$(date +\%F).sql.gz`

CSV export (`Settings → Export`) is a convenience snapshot of transactions, not a full database backup.

### Upgrades

Pull the new image and recreate the container; database migrations run automatically on container start:

```bash
docker compose pull && docker compose up -d
```

The `/health` endpoint returns HTTP 503 when the database connection is lost — suitable for uptime monitoring.

---
 
## ⚙️ Environment Variables
 
| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `6253` |
| `POSTGRES_USER` | PostgreSQL user (db service) | `finapp` |
| `POSTGRES_PASSWORD` | PostgreSQL password (db service) — **required**, use a URL-safe value such as `openssl rand -hex 16` | — |
| `POSTGRES_DB` | PostgreSQL database (db service) | `finapp` |
| `DATABASE_URL` | Full database URL — only for an external instance (PostgreSQL/MySQL), or a `file:` path for SQLite, the zero-config default. Compose builds the PostgreSQL URL from `POSTGRES_*` and sets it explicitly in `docker-compose.yml`; edit it there (a value in `.env` is not forwarded) | `file:./data/finapp.db` |
| `BETTER_AUTH_SECRET` | Auth signing secret, at least 32 characters (`openssl rand -hex 32`). Unset, the entrypoint generates one into the data volume | — |
| `TZ` | Timezone | `UTC` |
| `ALLOW_PRIVATE_NETWORKS` | Allow notification targets on private (RFC1918/CGNAT) addresses. Loopback and link-local stay blocked either way (SSRF protection, as in HomeHub) | `false` |
| `ALLOWED_HOSTS` | Comma-separated hosts, IPs or CIDR subnets exempt from the private-address check, e.g. a self-hosted Gotify that resolves to a LAN IP | — |
| `DEFAULT_LANG` | Default language for new users (`ru` or `en`) | `en` |
| `ENCRYPTION_KEY` | 64-char hex key for sensitive user data — **required**, the server does not start without it (`openssl rand -hex 32`) | — |
| `COINGECKO_API_KEY` | Server-wide CoinGecko API key, used when a user has not saved their own in Settings | — |
| `TRUSTED_ORIGINS` | Additional browser origins allowed to call the mutating API endpoints, comma-separated (the app's own `BETTER_AUTH_URL` origin is always allowed); empty trusts only the site's own host | — |
| `TRUSTED_PROXIES` | Trusted reverse-proxy IPs/CIDRs, comma-separated; empty ignores forwarded IPs for authentication and route rate limits. Restrict direct access to the origin and configure only proxies that overwrite or append the real sender to `X-Forwarded-For` | — |
| `PUSH_SEND_TIMEOUT` | Timeout for sending one Web Push notification, in milliseconds | `10000` |
 
---
 
## ⌨️ Keyboard Shortcuts
 
| Shortcut | Action |
|----------|--------|
| `Ctrl+Shift+K` | Open Command Palette |
| `Shift+/` | Show help |
| `Ctrl+Shift+N` | New transaction |
| `Esc` | Close modal |
| `Ctrl+Enter` | Save form |
 
---
 
## 🛠 Tech Stack
 
| Layer | Technologies |
|-------|-------------|
| **Backend** | Next.js route handlers (`/api/v1`), Drizzle ORM (SQLite/PostgreSQL/MySQL), better-auth, Web Push, Shoutrrr |
| **Frontend** | React 19, Next.js 16, Tailwind CSS v4 + daisyUI, TypeScript, Biome |
| **Infrastructure** | Docker, GitHub Actions, GHCR |
 
---

## 👪 Family Sharing

Every user keeps **private finances by default**. Anything can additionally be shared — per entity:

1. The **first run** creates the administrator at `/setup` — registration is never open. Everybody
   else joins through an **invitation link** the administrator creates in **Settings → Invitations**
   (`/invite?code=...`); one link creates one account, and each member then signs in with their own
   credentials. A failed account creation leaves the invitation available for another attempt.
   Concurrent attempts reserve the link for up to two minutes; interrupted reservations expire
   automatically. The lease state machine is shared with HomeHub and Familee. A resumed stale
   request cannot retain a second account: only its own fresh account without credentials, sessions
   or financial/domain references can be removed. Failed credential creation permits a retry;
   once a credential exists, the invitation stays consumed even if session creation fails.
2. Open an account, budget, debt or recurring rule and press **Share**. Grant access to the **whole family** or to **specific users**, with either permission:
   - **Can view** — the entity and its history appear in the grantee's lists, dashboards and reports
   - **Can edit** — additionally lets the grantee work with the data: add transactions to a shared account (transfers included), record payments on a shared debt
3. Shared entities are badged **Shared** for the owner and show the owner's name for the grantee. Un-share at any time from the same dialog.

Notes:
- **Categories and tags are global** — shared by every user of the instance.
- Only the owner can edit the entity itself (rename an account, change a budget limit); CRUD of transactions on a shared account requires the *edit* permission.
- Transactions store `created_by` — who actually entered them.
- Accounts with edit permission count towards the grantee's reports and net worth.

---

## 🔔 Notifications

Notifications are configured per-user in **Settings**:

- **Web Push** — generate your personal VAPID keys, subscribe the browser, and receive push notifications.
- **Shoutrrr** — configure one or more Shoutrrr URLs to send notifications to Telegram, Discord, Gotify, email, generic webhooks, etc. Gotify 3.x app tokens (`gtfya.…`) are supported; the URL form is `gotify://host/<token>` (no extra path segments such as `/messages`).

> **Note:** Web Push requires a secure context (`https://` or `localhost`). It will not work on plain `http://` IP addresses.

> **Note:** A Shoutrrr `generic` webhook URL carries its token in the query string. Point it at an `https://` endpoint only: on plain `http://` the token leaves your network in clear text and lands in the receiving server's access logs. FinApp stores the URL encrypted at rest, but that does not protect it in transit.

The app sends automatic notifications for:
- Recurring transaction created
- Upcoming debt due date
- Budget almost exhausted
- Budget exceeded
- Savings goal reached
- Debt fully paid
- Account overdrawn
- Failed login attempt
---
 
## 📅 Calendar feed (iCal)

**Settings → Access → Calendar feed** creates a personal iCal link you can paste into any
calendar app (Apple Calendar, Google Calendar, Thunderbird, DAVx⁵…). The feed is read-only and
lists the projected occurrences of your active recurring rules for the next 180 days — paid and
skipped dates are marked, your transactions and balances are never exposed.

Each link is a separate token. The full URL is shown once when it is created and only its hash is
stored, so revoke and re-create instead of sharing an old link. Revoking takes effect on the next
refresh.

> **Warning:** the token travels in the query string, which is where most proxies log requests. Put the
> feed behind a router that disables access logging, otherwise the link ends up in your reverse proxy's
> log file and in anything that reads it. With Traefik 3.x, add a second router to the container —
> a longer rule wins over the `Host`-only one (priority defaults to rule length), TLS comes from the
> `websecure` entrypoint, and the router must drop the forward-auth middleware your app uses, because a
> calendar client cannot answer a Tinyauth/ForwardAuth challenge:
>
> ```yaml
> labels:
>   - "traefik.http.routers.finapp-ics.rule=Host(`fin.example.com`) && PathPrefix(`/api/v1/recurring.ics`)"
>   - "traefik.http.routers.finapp-ics.entrypoints=websecure-internal,websecure-external"
>   - "traefik.http.routers.finapp-ics.middlewares=chain-no-auth@file"
>   - "traefik.http.routers.finapp-ics.service=finapp-svc"
>   - "traefik.http.routers.finapp-ics.observability.accesslogs=false"
> ```
>
> Check it took effect by asking for the feed from outside your LAN — it must return
> `200`/`text/calendar` rather than the gate page — and then confirm the proxy logged nothing:
> `grep -c 'recurring.ics' /path/to/access.log` stays at 0.
>
> The alternative is dropping query strings from every logged request
> (`--accesslog.fields.queryparameters.defaultmode=drop`), which also hides them while debugging.
---
 
## 📁 Project Structure
 
```
finapp/
├── src/
│   ├── app/               # Next.js App Router pages and the /api/v1 route handlers
│   ├── components/        # React components
│   ├── lib/               # API client, session, i18n, db (Drizzle ×3 dialects), services
│   └── locales/           # Web i18n translations
├── messages/              # Server-side i18n catalogue (API error bodies)
├── scripts/               # Runtime migrator, entrypoint, locale check, release notes
├── docs/adr/              # architecture decisions, one page each
├── .github/workflows/     # CI/CD
├── .env.example
├── docker-compose.yml
└── Dockerfile
```
 
---
 
## 🔌 API
 
REST API available at `/api/v1`:
 
`/auth` · `/users` (profile, sessions, 2FA, personal API tokens at `/users/tokens`) · `/setup` (the first run) · `/invites` and `/invite/:code` (invitation links) · `/admin` (user management, demo data) · `/accounts` (+ `/accounts/:id/card-terms`, `/accounts/:id/card-statements`) · `/transactions` (+ `/transactions/:id/attachments`) · `/attachments` · `/categories` · `/tags` · `/budgets` · `/debts` · `/recurring` (+ `/recurring.ics` calendar feed, `/recurring/feed-tokens`, `/recurring/occurrences`) · `/shares` · `/reports` (`summary`, `by-category`, `trend`, `net-worth`, `savings-rate`, `recurring-plan`, `dashboard`) · `/currencies` · `/rules` (auto-categorization, `/rules/preview`, `/rules/packs`) · `/import` (`/import/preview`, `/import/commit`, `/import/log`, `/import/csv` for old clients) · `/export` · `/notifications` · `/config` · `/health` · `/integrations` (a summary for another app of the household, and adding a transaction — authenticated by a personal API token)
 
---
 
## 🧑‍💻 Local Development
 
```bash
npm install && npm run dev
```

One Next.js app serves the UI and the `/api/v1` route handlers; there is no separate backend
to run. Requirements: Node.js 24+. A database is optional — SQLite is the zero-config default
(`DATABASE_URL` unset or `file:...`); set `DATABASE_URL` to a `postgres://…` or `mysql://…`
URL for PostgreSQL/MySQL. Migrations are applied at container start by `scripts/migrate.mjs`
(never rolled back automatically).

Checks: `npm test` runs the TypeScript typecheck, Biome, unit tests, the shared source
manifest check, and `scripts/check-messages.mjs` for `messages/en.json` and `messages/ru.json`.

---
 
## 📄 License
 
This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Development conventions

Environment numbers are whole decimal integers: blank values use their documented defaults, and invalid, zero, negative or out-of-range values are refused without logging them. The container validates and normalizes its internal `PORT` (1–65535) before generating secrets, migrating or starting the server. Optional OIDC settings are trimmed; issuer/client ID/client secret must be supplied together, with an HTTP(S) issuer. Signing and encryption secret bytes are not normalized. Web responses use the shared nosniff/frame/referrer/permissions baseline; domain CSP and route exceptions remain explicit.

Conditional write helpers verify affected-row counts and retain ownership predicates for readback. State transitions that change their own predicate use explicit claims instead; MySQL readback is not atomic `RETURNING`.

Calendar feed-token revocation checks the conditional write count, retaining the owner's scope and returning not-found for an already revoked token.

Dropdowns inherit their overlay keyboard scope: Escape closes an open menu before its dialog or palette, while a newly opened modal keeps priority over background menus.

Modal dialogs, tooltips, dropdown keyboard handling and confirmation queues use the same suite core. Dialogs keep focus and page scroll locked across nested windows; confirmations are answered in order and pending requests resolve as cancelled on teardown.

The suite uses the same `.gitattributes`: text files use LF on every platform, while binary assets remain byte-for-byte unchanged.

### Stored-secret format and optional migration

New connection and notification secrets use the shared authenticated `suite-secret:v1:` envelope (AES-256-GCM, 12-byte random IV, full 16-byte tag, version prefix authenticated as additional data). Existing secret formats remain readable; encryption keys and their encodings stay unchanged. FinApp also keeps reading legacy plaintext settings. Unknown or damaged versioned envelopes never fall back to plaintext.

Rewriting existing secrets is optional and never runs at startup. In a maintenance window, stop application writers and back up the database **and its existing encryption key**, then run from the application directory with the same database configuration and data volume:

```sh
node scripts/migrate-secrets.mjs
node scripts/migrate-secrets.mjs --apply --backup-confirmed
node scripts/migrate-secrets.mjs
```

The first command is read-only and reports counts. The apply command requires explicit backup acknowledgement, authenticates every stored ciphertext and checks column capacity before writing, then uses one transaction with row locks and exact compare-and-swap updates. MySQL tables must use InnoDB. Missing SQLite files are never created. Invalid secrets, a wrong key, oversized legacy plaintext or concurrent changes abort the migration; fix the cause and repeat dry-run. A connection error during commit can leave its outcome unknown, so always check dry-run before retrying. Already migrated values and null fields remain unchanged.

Use the current encryption environment variable exactly as configured; if absent or blank, the CLI reads the existing `.encryption-key` from the same data directory as the entrypoint. It never generates or rotates keys. Do not pass keys as command-line arguments. Output includes counts and generic errors, never stored values, credentials or database URLs.

Older application versions cannot read new envelopes, including secrets written normally after this update. Rolling back requires restoring the matching pre-upgrade database/key backup together with the old application. The migration does not modify schema, applied SQL migrations or production data automatically.

### Database contract checks

Database leases, write orchestration, bounded state keys and SQL error classification use the same suite core, with adapters preserving each application's schema, IDs and timestamp encoding. SQLite contracts run in `npm test`. Optional real PostgreSQL/MySQL checks run with an explicit disposable `TEST_DB_URL` whose database name starts with `suite_db_core_`:

```sh
node --import ./tests/resolve.mjs --test scripts/test-db-core.mjs
# After applying the application's migrations to a separate disposable fixture:
TEST_APP=APP node --import ./tests/resolve.mjs --test scripts/test-db-adapter.mjs
```

Set `TEST_APP` to the project name (`homehub`, `familee` or `finapp`); Familee's PostgreSQL contract also sets `TEST_PG_DRIVER=postgres-js`. The core fixture refuses a nonempty database. Never use a production database. MySQL readback preserves the complete ownership condition and is not atomic SQL RETURNING; state claims use affected-row checks instead.

## Shared application controls

The suite header, desktop/mobile navigation, account menu, language and theme controls, help dialog, notification feed, and footer share one implementation across HomeHub, Familee and FinApp. Help lists the implemented Ctrl/Cmd+K, ?, and Escape shortcuts. Notification failures remain visible and can be retried; failed read requests keep unread counts intact. Shared React/DOM contracts cover these controls alongside the modal contracts. The brand line allows room for descenders, and hover tooltips are shown after their viewport position is calculated.


Domain tests use Node strict assertions directly; the historical expect/matchObject compatibility shim has been removed. The shared test helper only applies SQLite migrations. This conversion reuses the already prepared suite-final changes instead of keeping a second assertion implementation.

Copied suite sources are pinned by `scripts/suite-files.json`. Run `node scripts/check-suite.mjs` to detect drift in this checkout; supply explicit `--peer project=directory` paths to compare repositories. Refreshing hashes requires all four repositories and refuses divergent copies.

### Container identity, file secrets and verification

Web images run as `node` (UID/GID 1000); HomeBro retains its unprivileged `agent` user and single-file runtime. Application ports, migration paths, Familee media and notification binaries remain application-specific. Web images use the same staged dependency closure, native SQLite pruning, init process and healthcheck pattern. Runtime images contain neither build compilers nor the old curl healthcheck dependency.

Before upgrading an existing root-owned volume, stop writers and back up its database, media and encryption/signing key files. Inspect the intended data directory and prepare ownership for the runtime UID/GID, or explicitly select a compatible container user. Prepare only the application's data/media/cache directories; never recursively change ownership of the mounted host root. Existing unreadable keys or unwritable databases stop startup; the image never repairs ownership or replaces existing secrets automatically. New named volumes inherit the image's prepared data-directory ownership. Custom UIDs also need access to cache/media paths and mounted secret files.

Docker secrets are supported through `DATABASE_URL_FILE`, signing/encryption variable names with `_FILE`, and `OIDC_CLIENT_SECRET_FILE`; FinApp also accepts `COINGECKO_API_KEY_FILE`, HomeBro `AGENT_TOKEN_FILE`. Configure only variables used by that application. File contents lose one trailing line ending; other bytes remain unchanged. A nonempty variable together with its `_FILE` fails startup, as do missing or empty files. Persisted generated-key files keep their previous decoding semantics. Publishing a newly generated key uses an atomic link within the data directory; filesystems without hard-link support should use a pre-created key or a file-backed environment secret. Secret files must be readable by the selected runtime user; contents and file paths are not printed by the loader. The maintenance secret-migration CLI also understands file-backed database URLs and encryption keys.

The shared CI tests code, builds the full runtime image and checks its non-root startup/health, then gates tag publication on real PostgreSQL/MySQL migration and storage contracts and notification Go tests where applicable. Familee keeps its seed/SQL smoke checks. Images publish only for version tags on native amd64/arm64 runners; beta tags are prereleases and do not move stable aliases. Release notes use published ancestor releases rather than timestamps or failed tags. The first release includes the initial commit. Unit discovery includes nested `.test.ts` and `.test.mjs` files across platforms.

Deployment remains an explicit operation. Public examples must use operator-supplied network addresses, resource limits, file-backed secrets and a reverse proxy; no owner's infrastructure belongs in repository files. Existing local Compose files are not changed by this infrastructure refactor.

Whitespace-only file secrets are rejected before fallback generation or startup. SQL fixture child processes inherit OS settings and explicit dummy/fixture values, excluding production secret files, proxies and Node preload flags.

Calendar feeds in Familee and FinApp share iCalendar text escaping, UTF-8 line folding, and CRLF serialization. Each app keeps its existing event identifiers and recurrence rules.

Run the shared catalogue checker with npm run test:i18n. Every catalogue in the root messages directory must contain the same nonempty text keys, including the required Russian and English catalogues.

The shared account screens use the cookie-authenticated profile API. API keys are shown when created and only their names, dates, and last four characters appear later. Keys created before this change have no recorded suffix. New passwords must contain at least 12 characters.

FinApp uses the suite’s Next Intl catalogue in the root messages directory. Profile manages identity, credentials and sessions. Settings groups appearance and language, notification delivery, API keys, and FinApp’s financial preferences and administration.

The web apps use the same theme stylesheet and delivery settings. Push registration is managed separately for each browser, and saved Shoutrrr targets stay on the server.

Web Push and Shoutrrr use the suite delivery implementation. The existing VAPID routes rotate keys and clear the account’s subscriptions in one transaction. A subscription endpoint already assigned to another account must be released before it can be registered again.
