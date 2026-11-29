# AstroCommerce

Multi-tenant AI assistant for small social-commerce businesses. See [CLAUDE.md](CLAUDE.md) for the architecture and rules.

## Getting started

Requires Node.js 20+ and Docker.

```sh
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
docker compose up -d db rustfs
cd backend
npm i
npm run db:migrate
npm run start:dev
```

Check it: <http://localhost:3000/health> → `{ "status": "ok", "db": "ok", "pgvector": true }`

Product images live in RustFS (S3-compatible, API on :9000, web console on <http://localhost:9001>, login with
`S3_ACCESS_KEY` / `S3_SECRET_KEY` from `.env`). The backend creates the `S3_BUCKET` bucket on startup and
makes its objects publicly readable, so the dashboard can show them by URL. Telegram gets the photo bytes
uploaded directly, so RustFS does not need to be reachable from the internet.

The database container creates two databases on first start: `astro` (app) and `astro_test` (backend tests).
If you change the init script, recreate the volume: `docker compose down -v && docker compose up -d db`.

## Telegram bot

The backend receives Telegram messages by **long polling** (`getUpdates`), so it needs no public URL,
domain or HTTPS: it works on a laptop or behind a home router.

1. In Telegram, chat with **@BotFather**, send `/newbot`, pick a name and a username ending in `bot`.
   Copy the token it gives you.
2. Make sure the backend is running with `TELEGRAM_POLLING=true` (the default) and migrations are applied
   (`npm run db:migrate` in `/backend`).
3. In the dashboard open **Settings → Telegram**, paste the token and click **Connect Telegram**. The backend
   checks the token with Telegram, removes any old webhook, and starts polling right away.
4. Open `t.me/<your_bot_username>` and send `/start`, then ask about a product.

Notes:
- Only **one** process may poll a bot. If you run more than one backend instance, set `TELEGRAM_POLLING=false`
  on all but one. A "409 Conflict" in the logs means two processes (or a webhook) are competing for the bot.
- Each bot can be connected to one store only. Disconnecting stops polling immediately.
- The bot answers private chats; group messages are ignored.

## Backend scripts (`/backend`)

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Run with watch mode |
| `npm run build` / `npm run start:prod` | Compile / run compiled output |
| `npm test` | Unit tests + e2e tests (needs the `db` container running) |
| `npm run test:e2e` | e2e tests only |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
