# AstroCommerce

AstroCommerce is a multi-tenant, self-hostable AI assistant for small social-commerce businesses (Bangladesh). Customers message a store's bot (Telegram first; Messenger/WhatsApp later). The bot answers product questions from that store's own catalog using RAG, understands English, Bangla and Banglish (romanized Bengali), identifies products from photos, takes orders inside the chat and decrements stock in real time. Merchants manage everything from a React dashboard.

## Fixed tech stack (do not substitute)
- Monorepo: /backend, /frontend, docker-compose.yml at the root.
- Backend: Node.js 20, TypeScript (strict), Express, zod for validation, pino for logging.
- Database: PostgreSQL 16 with pgvector (Docker image pgvector/pgvector:pg16). ORM: Drizzle ORM + drizzle-kit migrations, `pg` driver.
- AI: Google Gen AI SDK (`@google/genai`). Chat/vision model: `gemini-2.5-flash`. Embedding model: `gemini-embedding-001` with outputDimensionality = 768. Vector column: vector(768), cosine distance (`<=>`), HNSW index with vector_cosine_ops.
- Auth: JWT (jsonwebtoken) + bcrypt.
- Tests: Vitest + supertest. Tests run against a separate database `astro_test`.
- Frontend: React 18 + Vite + TypeScript, Tailwind CSS, React Router, TanStack Query.
- Channels: Telegram Bot API over HTTPS webhooks (plain fetch, no bot framework).
- Deployment: Docker + Docker Compose.

## Architecture (4 tiers)
1. Presentation: React merchant dashboard.
2. API gateway: Express. Receives channel webhooks, verifies them, resolves the store, converts payloads to one internal message format.
3. Conversational core: RAG pipeline (embed -> vector search -> prompt -> Gemini), image identification, order state machine.
4. Data: one Postgres DB with relational data AND product embeddings.

## Backend folder layout
backend/src/{config, db (schema, migrations, client), modules/<feature>/(routes, service, schema, *.test.ts), ai (gemini client, prompts), channels (telegram, ...), core (chat pipeline, order flow), middleware, utils}

## Non-negotiable rules
- Multi-tenancy: every store-owned table has store_id. Every query on store data MUST filter by store_id. Never trust a store_id from the request body; take it from the authenticated merchant or the verified webhook.
- The bot may only state product names, prices and stock that come from retrieved database rows. If nothing relevant is retrieved, it replies with a polite fallback. Never invent products.
- Orders are created only by backend code after validation, inside a DB transaction that locks the product row (SELECT ... FOR UPDATE). The LLM never writes to the DB directly.
- All Gemini calls go through one wrapper module (backend/src/ai/gemini.ts) with timeout + retry. In tests the wrapper is mocked; tests must never call the real API.
- Secrets only in .env (with an .env.example kept up to date). Never log tokens, passwords or full customer phone numbers.
- Response target: under 2.5 s per text message end to end.

## How we work
- The project is built in numbered parts. Only implement the part you are given. Do not build features from later parts, even if they seem useful.
- Every part must end with: all tests passing (`npm test` in each touched package), lint/type-check clean (`npm run typecheck`), and a short summary listing files changed and the exact commands I should run to verify.
- Prefer small, readable modules over clever abstractions. Add brief comments only where logic is non-obvious.
- If a requirement is ambiguous, choose the simplest option that fits these rules and say what you chose.
