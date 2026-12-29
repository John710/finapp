<p align="center">
  <img src="docs/logo.svg" alt="FinApp" width="96">
</p>

<h1 align="center">FinApp</h1>

На телефоне нижняя панель открывает обзор, операции, счета и планы. Через **Добавить** можно
быстро записать расход, доход или перевод.

<p align="center">Приложение для личных и семейных финансов на своём сервере.</p>

<p align="center">
  <a href="https://github.com/John710/finapp/pkgs/container/finapp"><img alt="Docker Image" src="https://ghcr-badge.egpl.dev/john710/finapp/size?color=%2344cc11&amp;tag=latest&amp;label=размер+образа"></a>
  <a href="https://github.com/John710/finapp/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/John710/finapp?color=%2344cc11"></a>
  <a href="https://github.com/John710/finapp/actions"><img alt="GitHub Actions" src="https://img.shields.io/github/actions/workflow/status/John710/finapp/docker.yml?label=сборка"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#быстрый-старт">Быстрый старт</a>
  · <a href="docs/guide.ru.md">Руководство</a>
  · <a href="https://github.com/John710/finapp/releases">Релизы</a>
  · <a href="https://github.com/John710/finapp/issues">Ошибки и предложения</a>
  · <a href="README.md">English</a>
</p>

![Финансовая сводка с балансами и графиками](docs/images/dashboard.png)

<details>
<summary>Ещё скриншоты</summary>

![Операции с фильтрами и категориями](docs/images/transactions.png)

</details>

## Возможности

- Смотрите историю баланса, доходы и расходы, счета, платежи, бюджеты и цели. Сравнивайте изменение баланса по дням с прошлыми месяцами.
- Ведите счета, операции, переводы и остатки в разных валютах.
- Планируйте бюджеты, регулярные платежи, накопления и долги.
- Импортируйте выписки, экспортируйте данные и делитесь выбранными счетами с семьёй.

## Быстрый старт

Понадобятся Docker и Docker Compose.

```bash
git clone https://github.com/John710/finapp.git
cd finapp
cp .env.example .env
```

Заполните `POSTGRES_PASSWORD` и `ENCRYPTION_KEY` в `.env`. Сгенерируйте значения командами `openssl rand -hex 16` и `openssl rand -hex 32` соответственно. Compose запустит PostgreSQL. Если адрес приложения отличается от стандартного, укажите его в `BETTER_AUTH_URL`.

```bash
docker compose up -d
```

Откройте `http://localhost:6253` и пройдите первоначальную настройку.

### Вход через OpenID Connect

Укажите `OIDC_ISSUER`, `OIDC_CLIENT_ID` и `OIDC_CLIENT_SECRET`, чтобы провайдер
появился на странице входа. Зарегистрируйте у провайдера публичный адрес приложения
с путём `/api/auth/callback/oidc`. Используйте конфиденциальный клиент, поток
Authorization Code и области доступа `openid profile email`. В Docker можно
смонтировать секрет и указать его путь в `OIDC_CLIENT_SECRET_FILE`.

### Почта аккаунта

Чтобы включить подтверждение email и восстановление пароля, задайте
`AUTH_SMTP_URL_FILE` (или `AUTH_SMTP_URL`) и `AUTH_SMTP_FROM`. Поддерживается
SMTP с STARTTLS (`smtp://`) или с TLS при подключении (`smtps://`).
Переменные перечислены в [.env.example](.env.example).

## Документация

- [Руководство](docs/guide.ru.md) — настройка и разработка.
- Примеры настроек — [`.env.example`](.env.example), [`docker-compose.yml`](docker-compose.yml).
- [Список изменений](CHANGELOG.md) · [Образы](https://github.com/John710/finapp/pkgs/container/finapp).
- [Лицензия MIT](LICENSE).
