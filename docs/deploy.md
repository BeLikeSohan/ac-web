# Deploying a test copy to a VM

One VM runs everything with Docker Compose: Postgres, RustFS, the backend and the frontend (the dashboard served by Caddy).
Caddy terminates HTTPS (automatic certificate) and serves one domain:

| Path                | Goes to                     |
| ------------------- | --------------------------- |
| `/api/*`, `/health` | backend (NestJS, :3000)     |
| `/astro-products/*` | RustFS (product images)     |
| everything else     | built React dashboard       |

Postgres and the RustFS API are not published. The RustFS console is bound to the
VM's localhost only.

Files: `docker-compose.prod.yml` (standalone, independent of the dev `docker-compose.yml`), `deploy/Caddyfile`, `backend/Dockerfile`, `frontend/Dockerfile`.

## 1. VM and DNS
- Ubuntu 24.04, at least 2 vCPU and 4 GB RAM (for building the images). Open ports 22, 80 and 443 only.
- Add a DNS A record: `acs.washiul.com` → the VM's public IP. With Cloudflare, use "DNS only"
  (grey cloud) so Caddy can get its certificate.

## 2. Docker
```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER   # log out and back in
docker compose version
```

## 3. Code and `.env`
```bash
git clone <repo-url> ~/ac-web && cd ~/ac-web
cp .env.example .env && chmod 600 .env
openssl rand -hex 24            # run 3x: DB password, JWT secret, S3 secret
```
In `.env`, set (use hex secrets so the database URL needs no escaping):
```
COMPOSE_FILE=docker-compose.prod.yml
DOMAIN=acs.washiul.com
NODE_ENV=production
POSTGRES_PASSWORD=<hex1>
DATABASE_URL=postgresql://astro:<hex1>@db:5432/astro
TEST_DATABASE_URL=postgresql://astro:<hex1>@db:5432/astro_test
FRONTEND_URL=https://acs.washiul.com
JWT_SECRET=<hex2>
OPENAI_API_KEY=sk-...
S3_ENDPOINT=http://rustfs:9000
S3_PUBLIC_URL=https://acs.washiul.com
S3_SECRET_KEY=<hex3>
```
`POSTGRES_PASSWORD` is only applied when the database volume is first created.

## 4. Start and migrate
```bash
docker compose up -d --build
docker compose run --rm backend npx ts-node src/db/cli.ts migrate
# optional demo data (creates the public demo login, test servers only):
docker compose run --rm backend npx ts-node src/db/cli.ts seed
```

## 5. Verify
```bash
curl https://acs.washiul.com/health
docker compose logs -f backend frontend
```
Open `https://acs.washiul.com`, sign up, add a product with an image and connect a Telegram bot.
Use a different bot from your local dev one: only one process can long-poll a bot token.

## Operations
- Update: `git pull && docker compose up -d --build`, then run the migrate command again.
- Backup: `docker compose exec db pg_dump -U astro astro > backup-$(date +%F).sql`
- RustFS console: `ssh -L 9001:localhost:9001 <user>@<vm-ip>`, then open http://localhost:9001.

## Troubleshooting
- No certificate: DNS doesn't point at the VM yet, port 80 is closed, or the Cloudflare proxy is on (`docker compose logs frontend`).
- `npm ci` fails on bcrypt: add `RUN apt-get update && apt-get install -y python3 make g++` before `npm ci` in `backend/Dockerfile`.
- CORS errors: `FRONTEND_URL` must be exactly `https://acs.washiul.com` (no trailing slash).
