# AstroCommerce

AstroCommerce is a multi-tenant, self-hostable AI assistant for small social-commerce businesses (Bangladesh). Customers message a store's bot (Telegram first; Messenger/WhatsApp later). The bot answers product questions from that store's own catalog using RAG, understands English, Bangla and Banglish (romanized Bengali), identifies products from photos, takes orders inside the chat and decrements stock in real time. Merchants manage everything from a React dashboard.

## Fixed tech stack (do not substitute)
- Monorepo: /backend, /frontend, docker-compose.yml at the root.
- Backend: NestJS 10+ on Node.js 20 (default Express adapter), TypeScript (strict). @nestjs/config for env, zod DTOs via nestjs-zod with a global ZodValidationPipe, nestjs-pino for logging.
- Database: PostgreSQL 16 with pgvector (Docker image pgvector/pgvector:pg16). ORM: Drizzle ORM + drizzle-kit migrations, `pg` driver.
- AI: Google Gen AI SDK (`@google/genai`). Chat/vision model: `gemini-3.1-flash-lite`. Embedding model: `gemini-embedding-001` with outputDimensionality = 768. Vector column: vector(768), cosine distance (`<=>`), HNSW index with vector_cosine_ops.
- Auth: JWT via @nestjs/jwt + bcrypt, enforced by a global guard.
- Tests: backend uses Jest + supertest + @nestjs/testing (the Nest default); frontend uses Vitest + React Testing Library. Backend tests run against a separate database `astro_test`.
- Frontend: React 18 + Vite + TypeScript, Tailwind CSS, React Router, TanStack Query.
- Channels: Telegram Bot API over HTTPS webhooks (plain fetch, no bot framework).
- Deployment: Docker + Docker Compose.

## Architecture (4 tiers)
1. Presentation: React merchant dashboard.
2. API gateway: NestJS controllers + guards. Receives channel webhooks, verifies them, resolves the store, converts payloads to one internal message format.
3. Conversational core: RAG pipeline (embed -> vector search -> prompt -> Gemini), image identification, order state machine.
4. Data: one Postgres DB with relational data AND product embeddings.

## Backend folder layout
backend/src/{main.ts, app.module.ts, config, db (DbModule: Drizzle schema, migrations, DRIZZLE provider), modules/<feature>/(<feature>.module.ts, <feature>.controller.ts, <feature>.service.ts, dto/ with zod schemas, *.spec.ts), ai (AiModule: GeminiService, prompts), channels (TelegramModule, ...), core (CoreModule: RetrievalService, ChatService, OrderFlowService), common (guards, decorators, filters, pipes)}; e2e specs in backend/test. Use Nest dependency injection everywhere: one module per feature, services injected, no hand-made singletons.

## Non-negotiable rules
- Multi-tenancy: every store-owned table has store_id. Every query on store data MUST filter by store_id. Never trust a store_id from the request body; take it from the authenticated merchant or the verified webhook.
- The bot may only state product names, prices and stock that come from retrieved database rows. If nothing relevant is retrieved, it replies with a polite fallback. Never invent products.
- Orders are created only by backend code after validation, inside a DB transaction that locks the product row (SELECT ... FOR UPDATE). The LLM never writes to the DB directly.
- All Gemini calls go through one injectable GeminiService (backend/src/ai/gemini.service.ts) with timeout + retry. In tests it is swapped for a fake with Test.createTestingModule(...).overrideProvider(GeminiService); tests must never call the real API.
- Secrets only in .env (with an .env.example kept up to date). Never log tokens, passwords or full customer phone numbers.
- Response target: under 2.5 s per text message end to end.

## How we work
- The project is built in numbered parts. Only implement the part you are given. Do not build features from later parts, even if they seem useful.
- Every part must end with: all tests passing (`npm test` in each touched package), lint/type-check clean (`npm run typecheck`), and a short summary listing files changed and the exact commands I should run to verify.
- Prefer small, readable modules over clever abstractions. Add brief comments only where logic is non-obvious.
- If a requirement is ambiguous, choose the simplest option that fits these rules and say what you chose.
