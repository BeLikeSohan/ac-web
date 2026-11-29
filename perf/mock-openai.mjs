// Mock OpenAI API for performance tests. Never calls the real API.
// Implements the two endpoints the backend uses:
//   POST /v1/embeddings        -> deterministic hashed vectors (similar text => similar vector)
//   POST /v1/chat/completions  -> a valid chat-turn JSON reply that cites a product from PRODUCT DATA
// Simulated latency (ms) via env: MOCK_EMBED_MS, MOCK_CHAT_MS (+/- 20% jitter).
// Latency can also be changed at runtime: POST /__config {"embedMs":..,"chatMs":..}
import http from 'node:http';

const PORT = Number(process.env.MOCK_OPENAI_PORT ?? 4010);
const cfg = {
  embedMs: Number(process.env.MOCK_EMBED_MS ?? 0),
  chatMs: Number(process.env.MOCK_CHAT_MS ?? 0),
};
const stats = { embeddings: 0, chat: 0 };

const jitter = (ms) => (ms > 0 ? ms * (0.8 + Math.random() * 0.4) : 0);
// ms=0 skips setTimeout entirely: on Windows even setTimeout(0) can cost ~15 ms of timer granularity.
const wait = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, jitter(ms))) : Promise.resolve());

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Shared baseline + bag-of-words hashing: every vector is fairly similar (cosine ~0.6-0.9),
// so vector search returns a realistic k results instead of nothing.
function embed(text, dims) {
  const v = new Float64Array(dims).fill(0.04);
  const words = String(text).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  for (const w of words) {
    const h = hash(w);
    v[h % dims] += 1;
    v[(h >>> 8) % dims] += 0.5;
  }
  let norm = 0;
  for (const x of v) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  return Array.from(v, (x) => x / norm);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function chatReply(body) {
  const system = body.messages?.find((m) => m.role === 'system')?.content ?? '';
  const ids = [...system.matchAll(/id: ([0-9a-f-]{36})/g)].map((m) => m[1]);
  const names = [...system.matchAll(/name: (.+)/g)].map((m) => m[1].trim());
  const reply = ids.length
    ? `We have ${names[0] ?? 'that item'} in stock. Would you like to order it?`
    : "Sorry, we don't have that item right now. Can I help with something else?";
  const turn = {
    reply,
    intent: 'browse',
    order: {
      productId: null,
      quantity: null,
      size: null,
      color: null,
      customerName: null,
      phone: null,
      address: null,
    },
  };
  return {
    id: `chatcmpl-mock-${stats.chat}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: body.model,
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: JSON.stringify(turn), refusal: null },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: Math.ceil(system.length / 4), completion_tokens: 60, total_tokens: 0 },
  };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/__stats') return send(res, 200, { ...stats, ...cfg });
    if (req.method === 'POST' && req.url === '/__config') {
      Object.assign(cfg, await readBody(req));
      return send(res, 200, cfg);
    }
    if (req.method === 'POST' && req.url === '/v1/embeddings') {
      const body = await readBody(req);
      const inputs = Array.isArray(body.input) ? body.input : [body.input];
      const dims = body.dimensions ?? 1536;
      stats.embeddings++;
      await wait(cfg.embedMs);
      return send(res, 200, {
        object: 'list',
        model: body.model,
        data: inputs.map((t, index) => ({ object: 'embedding', index, embedding: embed(t, dims) })),
        usage: { prompt_tokens: 0, total_tokens: 0 },
      });
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const body = await readBody(req);
      stats.chat++;
      await wait(cfg.chatMs);
      return send(res, 200, chatReply(body));
    }
    send(res, 404, { error: { message: `mock: no route ${req.method} ${req.url}` } });
  } catch (e) {
    send(res, 500, { error: { message: String(e) } });
  }
});

server.keepAliveTimeout = 30_000;
server.listen(PORT, () => console.log(`mock-openai listening on ${PORT}`, cfg));
