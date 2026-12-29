<p align="center">
  <img src="docs/logo.svg" alt="FinApp" width="96">
</p>

<h1 align="center">FinApp</h1>

On phones, the tab bar opens the overview, transactions, accounts and planning.
Use **Add** to start a new expense, income or transfer.

<p align="center">A self-hosted app for personal and household finances.</p>

<p align="center">
  <a href="https://github.com/John710/finapp/pkgs/container/finapp"><img alt="Docker Image" src="https://ghcr-badge.egpl.dev/john710/finapp/size?color=%2344cc11&amp;tag=latest&amp;label=image+size"></a>
  <a href="https://github.com/John710/finapp/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/John710/finapp?color=%2344cc11"></a>
  <a href="https://github.com/John710/finapp/actions"><img alt="GitHub Actions" src="https://img.shields.io/github/actions/workflow/status/John710/finapp/docker.yml?label=build"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a>
  · <a href="docs/guide.md">Guide</a>
  · <a href="https://github.com/John710/finapp/releases">Releases</a>
  · <a href="https://github.com/John710/finapp/issues">Issues</a>
  · <a href="README.ru.md">Русский</a>
</p>

![Financial overview with balances and charts](docs/images/dashboard.png)

<details>
<summary>More screenshots</summary>

![Transactions with filters and categories](docs/images/transactions.png)

</details>

## Features

- See balance history, cash flow, accounts, payments, budgets and goals. Compare the current month's daily balance changes with previous months.
- Track accounts, transactions, transfers and balances in multiple currencies.
- Plan budgets, recurring payments, savings goals and debts.
- Import statements, export data and share selected accounts with family members.

## Quick start

You need Docker and Docker Compose.

```bash
git clone https://github.com/John710/finapp.git
cd finapp
cp .env.example .env
```

Set `POSTGRES_PASSWORD` and `ENCRYPTION_KEY` in `.env`. Generate their values with `openssl rand -hex 16` and `openssl rand -hex 32`, respectively. The Compose file starts PostgreSQL. Set `BETTER_AUTH_URL` to your browser address if it differs from the default.

```bash
docker compose up -d
```

Open `http://localhost:6253` and complete the initial setup.

### OpenID Connect

Set `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` to show the provider
on the sign-in page. Register the application's public URL followed by
`/api/auth/callback/oidc` as the callback. Use a confidential client with the
authorization-code grant and the `openid profile email` scopes. In Docker,
mount a secret and set `OIDC_CLIENT_SECRET_FILE` as the alternative to
`OIDC_CLIENT_SECRET`.

### Account email

Set `AUTH_SMTP_URL_FILE` (or `AUTH_SMTP_URL`) and `AUTH_SMTP_FROM` to enable email
confirmation and password recovery. Use an SMTP relay with STARTTLS (`smtp://`) or
implicit TLS (`smtps://`). See [.env.example](.env.example) for the variable names.

## Documentation

- [Guide](docs/guide.md) — configuration and development.
- Configuration examples — [`.env.example`](.env.example), [`docker-compose.yml`](docker-compose.yml).
- [Changelog](CHANGELOG.md) · [Container images](https://github.com/John710/finapp/pkgs/container/finapp).
- [MIT license](LICENSE).
