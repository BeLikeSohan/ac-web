# ac-web

- `backend/` — NestJS 11 + TypeORM (PostgreSQL), REST API under `/api`
- `frontend/` — React 19 + Vite, served by nginx in Docker
- `docker-compose.yml` — postgres + backend + frontend

## Run with Docker

```bash
docker compose up --build
```

- Frontend: http://localhost:8080 (nginx proxies `/api` to the backend)
- Backend: http://localhost:3000/api (health: `/api/health`)
- Postgres: `localhost:5432` (postgres / postgres, db `app`)

Override DB credentials by copying `.env.example` to `.env`.

## Local development

```bash
docker compose up -d postgres
cd backend && cp .env.example .env && npm install && npm run start:dev
cd frontend && npm install && npm run dev   # http://localhost:5173, proxies /api to :3000
```

## API

| Method | Path             | Body                           |
| ------ | ---------------- | ------------------------------ |
| GET    | `/api/items`     |                                |
| GET    | `/api/items/:id` |                                |
| POST   | `/api/items`     | `{ "title": string }`          |
| PATCH  | `/api/items/:id` | `{ "title"?, "done"?: bool }`  |
| DELETE | `/api/items/:id` |                                |

> `DB_SYNC=true` lets TypeORM auto-create tables from entities. Disable it and use migrations for production.
