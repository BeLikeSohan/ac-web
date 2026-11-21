# AstroCommerce

Multi-tenant AI assistant for small social-commerce businesses. See [CLAUDE.md](CLAUDE.md) for the architecture and rules.

## Getting started

Requires Node.js 20+ and Docker.

```sh
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
docker compose up -d db
cd backend
npm i
npm run start:dev
```

Check it: <http://localhost:3000/health> → `{ "status": "ok", "db": "ok", "pgvector": true }`

The database container creates two databases on first start: `astro` (app) and `astro_test` (backend tests).
If you change the init script, recreate the volume: `docker compose down -v && docker compose up -d db`.

## Backend scripts (`/backend`)

| Script | What it does |
| --- | --- |
| `npm run start:dev` | Run with watch mode |
| `npm run build` / `npm run start:prod` | Compile / run compiled output |
| `npm test` | Unit tests + e2e tests (needs the `db` container running) |
| `npm run test:e2e` | e2e tests only |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
