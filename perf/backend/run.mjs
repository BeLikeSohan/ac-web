// Backend performance run against a MOCK OpenAI API (perf/mock-openai.mjs).
// Usage (from repo root):  node perf/backend/run.mjs
// Needs a pgvector Postgres reachable at PERF_DATABASE_URL (default: localhost:5433/astro_perf).
// WARNING: wipes and reseeds that database. Never point it at real data.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runLoad, sleep } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const backendDir = path.join(root, 'backend');
const outDir = path.join(root, 'perf', 'results');
fs.mkdirSync(outDir, { recursive: true });
const sampleFile = path.join(outDir, 'backend-samples.jsonl');
fs.rmSync(sampleFile, { force: true });

const QUICK = process.argv.includes('--quick'); // shorter phases for a smoke run
const D = (ms) => (QUICK ? Math.min(ms, 4000) : ms);

const API_PORT = 3100;
const MOCK_PORT = 4010;
const API = `http://localhost:${API_PORT}`;
const MOCK = `http://localhost:${MOCK_PORT}`;
const DB_URL = process.env.PERF_DATABASE_URL ?? 'postgresql://astro:perf@localhost:5433/astro_perf';

const env = {
  ...process.env,
  NODE_ENV: 'production', // JSON logs, no pino-pretty: closest to a real deployment
  PORT: String(API_PORT),
  DATABASE_URL: DB_URL,
  TEST_DATABASE_URL: DB_URL,
  FRONTEND_URL: process.env.PERF_FRONTEND_URL ?? 'http://localhost:4173',
  JWT_SECRET: 'perf-only-secret-not-for-production',
  OPENAI_API_KEY: 'sk-mock-perf',
  OPENAI_BASE_URL: `${MOCK}/v1`,
  OPENAI_TIMEOUT_MS: '8000',
};

const children = [];
function start(name, cmd, args, opts = {}) {
  const log = fs.openSync(path.join(outDir, `${name}.log`), 'w');
  const child = spawn(cmd, args, { env, stdio: ['ignore', log, log], ...opts });
  children.push(child);
  return child;
}
function cleanup() {
  for (const c of children) if (c.exitCode === null) c.kill();
}
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

function runSync(label, args, cwd = backendDir) {
  console.log(`> ${label}`);
  // db:reset refuses NODE_ENV=production, so setup commands run as development.
  const r = spawnSync(process.execPath, args, { cwd, env: { ...env, NODE_ENV: 'development' }, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${label} failed (${r.status})`);
}

async function waitFor(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await sleep(300);
  }
  throw new Error(`timed out waiting for ${url}`);
}

const mockConfig = (embedMs, chatMs) =>
  fetch(`${MOCK}/__config`, { method: 'POST', body: JSON.stringify({ embedMs, chatMs }) });

// ---------- setup ----------
start('mock-openai', process.execPath, [path.join(root, 'perf', 'mock-openai.mjs')]);
await waitFor(`${MOCK}/__stats`);

runSync('build backend', ['node_modules/@nestjs/cli/bin/nest.js', 'build']);
runSync('reset + seed perf DB', ['node_modules/ts-node/dist/bin.js', 'src/db/cli.ts', 'reset']);

const mainJs = ['dist/src/main.js', 'dist/main.js'].find((p) => fs.existsSync(path.join(backendDir, p)));
const backend = start('backend', process.execPath, ['-r', path.join(here, 'sampler.cjs'), mainJs], {
  cwd: backendDir,
  env: { ...env, PERF_SAMPLE_FILE: sampleFile },
});
await waitFor(`${API}/health`);
console.log(`backend up (pid ${backend.pid})`);

const login = await (
  await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'demo@astro.test', password: 'Demo1234!' }),
  })
).json();
const auth = { authorization: `Bearer ${login.token}` };
const json = { ...auth, 'content-type': 'application/json' };
const [store] = await (await fetch(`${API}/api/stores`, { headers: auth })).json();
const S = `${API}/api/stores/${store.id}`;
await fetch(`${S}/products/reindex`, { method: 'POST', headers: auth });

// ---------- scenarios ----------
const scenarios = [];
async function scenario(id, label, opts) {
  process.stdout.write(`- ${label} (c=${opts.concurrency}) ... `);
  const r = await runLoad(opts);
  scenarios.push({ id, label, ...r });
  console.log(`${r.rps.toFixed(0)} rps, p50 ${r.p50.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, p99 ${r.p99.toFixed(1)} ms, errors ${r.errors}${r.firstError ? ` (${r.firstError})` : ''}`);
  await sleep(3000); // idle gap so phases are visible in CPU/memory timelines
}

const CATEGORIES = ['Panjabi', 'Saree', 'Kurti', 'Shirt', 'Three-piece', 'Shoes', 'Bags'];
const COLORS = ['red', 'blue', 'white', 'black', 'green', 'maroon', 'yellow'];
await scenario('product_create', 'POST product (validate + embed + insert)', {
  concurrency: 10,
  durationMs: D(15000),
  makeRequest: (vu, i) => {
    const cat = CATEGORIES[(vu + i) % CATEGORIES.length];
    const color = COLORS[i % COLORS.length];
    return {
      url: `${S}/products`,
      init: {
        method: 'POST',
        headers: json,
        body: JSON.stringify({
          name: `${color} ${cat} ${vu}-${i}`,
          description: `Comfortable ${color} ${cat.toLowerCase()} made of cotton, perfect for Eid and daily wear.`,
          category: cat,
          price: 500 + ((vu * 37 + i * 13) % 4500),
          sku: `PERF-${vu}-${i}`,
          stock_quantity: (i * 7) % 60,
          attributes: { sizes: ['S', 'M', 'L', 'XL'], colors: [color] },
        }),
      },
    };
  },
});

// Synthetic order history so list + analytics queries have real work (inserted directly; this
// is test data setup, not the app's order path).
{
  const require = createRequire(path.join(backendDir, 'package.json'));
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: DB_URL });
  await pool.query(
    `INSERT INTO customers (store_id, channel, channel_user_id, display_name)
     SELECT $1, 'telegram', 'perf-cust-' || g, 'Customer ' || g FROM generate_series(1, 400) g`,
    [store.id],
  );
  await pool.query(
    `WITH c AS (SELECT id, row_number() OVER () rn FROM customers WHERE store_id = $1),
          p AS (SELECT id, name, price, row_number() OVER () rn, count(*) OVER () cnt FROM products WHERE store_id = $1),
          o AS (
            INSERT INTO orders (store_id, customer_id, order_number, status, customer_name, phone, delivery_address, total_amount, created_at)
            SELECT $1, c.id, g, (ARRAY['pending','confirmed','shipped','delivered','cancelled'])[1 + g % 5]::order_status,
                   'Customer ' || g, '017' || lpad((g * 7919 % 100000000)::text, 8, '0'), 'House ' || g || ', Dhaka',
                   0, now() - (g % 90) * interval '1 day' - (g % 24) * interval '1 hour'
            FROM generate_series(1, 3000) g JOIN c ON c.rn = 1 + g % 400
            RETURNING id, order_number)
     INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
     SELECT o.id, p.id, p.name, p.price, 1 + o.order_number % 3
     FROM o JOIN p ON p.rn = 1 + (o.order_number * 31) % p.cnt`,
    [store.id],
  );
  await pool.query(
    `UPDATE orders o SET total_amount = s.t FROM (SELECT order_id, sum(unit_price * quantity) t FROM order_items GROUP BY order_id) s
     WHERE s.order_id = o.id AND o.store_id = $1`,
    [store.id],
  );
  const counts = (await pool.query(
    `SELECT (SELECT count(*) FROM products WHERE store_id=$1) products, (SELECT count(*) FROM orders WHERE store_id=$1) orders`,
    [store.id],
  )).rows[0];
  console.log(`dataset: ${counts.products} products, ${counts.orders} orders`);
  scenarios.dataset = counts;
  await pool.end();
}

await scenario('health', 'GET /health (framework baseline)', {
  concurrency: 50,
  durationMs: D(15000),
  makeRequest: () => ({ url: `${API}/health` }),
});

const reads = [
  () => `${S}/products?page=1&pageSize=20`,
  (i) => `${S}/products?page=${1 + (i % 20)}&pageSize=50&sort=price`,
  (i) => `${S}/products?q=${['panjabi', 'saree', 'red', 'cotton'][i % 4]}&pageSize=20`,
  () => `${S}/products/categories`,
  (i) => `${S}/orders?page=${1 + (i % 10)}`,
  () => `${S}/analytics/summary`,
  () => `${S}/conversations`,
];
await scenario('dashboard_reads', 'Dashboard reads mix (products/orders/analytics/conversations)', {
  concurrency: 25,
  durationMs: D(20000),
  makeRequest: (vu, i) => ({ url: reads[(vu + i) % reads.length](i), init: { headers: auth } }),
});

const QUERIES = ['lal panjabi ache?', 'jamdani saree price koto', 'cotton kurti for eid', 'blue shirt L size', 'বাচ্চাদের জামা', 'wedding saree', 'black shoes 42'];
await scenario('search', 'GET search (embed + pgvector HNSW)', {
  concurrency: 25,
  durationMs: D(15000),
  makeRequest: (vu, i) => ({ url: `${S}/search?q=${encodeURIComponent(QUERIES[(vu + i) % QUERIES.length])}`, init: { headers: auth } }),
});

const chatReq = (tag) => (vu, i) => ({
  url: `${S}/playground/chat`,
  init: {
    method: 'POST',
    headers: json,
    // new session every 10 turns, like a real customer conversation
    body: JSON.stringify({ sessionId: `${tag}-${vu}-${Math.floor(i / 10)}`, text: QUERIES[(vu + i) % QUERIES.length] }),
  },
});

// Concurrency ladder with zero OpenAI latency = pure backend cost of the chat pipeline.
for (const c of QUICK ? [1, 10] : [1, 5, 10, 25, 50, 100]) {
  await scenario(`chat_c${c}`, `Chat (mock 0 ms) c=${c}`, { concurrency: c, durationMs: D(15000), makeRequest: chatReq(`ladder${c}`) });
}

// Realistic latency: roughly what gpt-4.1-mini + text-embedding-3-small take from Dhaka.
await mockConfig(150, 900);
for (const c of QUICK ? [10] : [10, 50, 100]) {
  await scenario(`chat_real_c${c}`, `Chat (mock 150 ms embed + 900 ms LLM) c=${c}`, { concurrency: c, durationMs: D(25000), makeRequest: chatReq(`real${c}`) });
}
await mockConfig(0, 0);

await scenario('login', 'POST /auth/login (bcrypt)', {
  concurrency: 10,
  durationMs: D(15000),
  makeRequest: () => ({
    url: `${API}/api/auth/login`,
    init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'demo@astro.test', password: 'Demo1234!' }) },
  }),
});

await scenario('soak', 'Soak: chat (mock 0 ms) c=20 for 90 s (memory growth)', {
  concurrency: 20,
  durationMs: D(90000),
  makeRequest: chatReq('soak'),
});

// ---------- write results ----------
await sleep(1000);
const samples = fs.readFileSync(sampleFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const result = {
  generatedAt: new Date().toISOString(),
  quick: QUICK,
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memGB: +(os.totalmem() / 2 ** 30).toFixed(1), node: process.version, platform: `${os.platform()} ${os.release()}` },
  dataset: scenarios.dataset,
  mockCalls: await (await fetch(`${MOCK}/__stats`)).json(),
  scenarios: scenarios.map(({ perSecond, ...s }) => ({ ...s, perSecond })),
  samples,
};
fs.writeFileSync(path.join(outDir, 'backend.json'), JSON.stringify(result));
console.log(`wrote ${path.relative(root, path.join(outDir, 'backend.json'))} (${samples.length} samples)`);
cleanup();
process.exit(0);
