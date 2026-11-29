# Performance tests

Load, CPU, memory and rendering tests for the backend and the merchant dashboard. The OpenAI API is
**mocked**: nothing here calls the real API or spends tokens.

| Path | What it does |
| --- | --- |
| `mock-openai.mjs` | Fake OpenAI server (port 4010): `/v1/embeddings` and `/v1/chat/completions`. Latency is set with `MOCK_EMBED_MS` / `MOCK_CHAT_MS` or `POST /__config`. The backend uses it via the OpenAI SDK's standard `OPENAI_BASE_URL` variable, so no app code changes. |
| `backend/run.mjs` | Builds the backend, wipes and reseeds the perf DB, starts the backend with a CPU/memory sampler, and runs the load scenarios. Writes `results/backend.json`. |
| `backend/sampler.cjs` | Preloaded into the backend process. Logs CPU %, RSS, heap and event-loop delay every 250 ms. |
| `frontend/run.mjs` | Production-builds the dashboard and drives headless Chrome over the DevTools protocol: page loads (desktop and throttled phone), a leak check, main-thread CPU, scroll FPS, and playground round-trips. Writes `results/frontend.json`. |
| `report/build.mjs` | Renders `report/index.html` (charts) from both result files plus `report/findings.json`. |

## Run it

You need Docker. The perf DB is its own container on port **5433**, so your dev DB is never touched:

```powershell
docker run -d --name astro-perf-db -e POSTGRES_USER=astro -e POSTGRES_PASSWORD=perf -e POSTGRES_DB=astro_perf -p 5433:5432 pgvector/pgvector:pg16
```

Then, from the repo root:

```powershell
node perf/backend/run.mjs
```

```powershell
node perf/frontend/run.mjs
```

```powershell
node perf/report/build.mjs
```

For report figures (one `.svg` + one 1920 px `.png` per chart in `report/figures/`, with
`CAPTIONS.md`), run the command below. Google Docs can't insert SVG, so use the PNGs there. They are
drawn 640 px wide, about the 6.5 in text width of a Docs page with 1 in margins.

```powershell
node perf/report/figures.mjs
```

Add `--quick` to either run script for a short smoke run (about 1 minute). A full backend run takes
about 7 minutes; the frontend run takes about 3.

`backend/run.mjs` **drops and recreates** the database at `PERF_DATABASE_URL`
(default `postgresql://astro:perf@localhost:5433/astro_perf`). Never point it at real data.

Ports used: 3100 (backend), 4010 (mock), 4173 (dashboard preview), 9333 (Chrome DevTools).
