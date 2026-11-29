// Frontend performance run: production build of the dashboard, driven in headless Chrome over
// the DevTools protocol. Backend + mock OpenAI are started here; the perf DB must already be
// seeded by `node perf/backend/run.mjs`.
// Usage (from repo root):  node perf/frontend/run.mjs [--quick]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const backendDir = path.join(root, 'backend');
const frontendDir = path.join(root, 'frontend');
const outDir = path.join(root, 'perf', 'results');
const feDist = path.join(root, 'perf', '.fe-dist');
fs.mkdirSync(outDir, { recursive: true });

const QUICK = process.argv.includes('--quick');
const RUNS = QUICK ? 1 : 3;
const CYCLES = QUICK ? 3 : 15;
const API_PORT = 3100, MOCK_PORT = 4010, WEB_PORT = 4173, CDP_PORT = 9333;
const API = `http://localhost:${API_PORT}`;
const WEB = `http://localhost:${WEB_PORT}`;
const MOCK = `http://localhost:${MOCK_PORT}`;
const DB_URL = process.env.PERF_DATABASE_URL ?? 'postgresql://astro:perf@localhost:5433/astro_perf';
const CHROME = process.env.CHROME_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));

const env = {
  ...process.env,
  NODE_ENV: 'production',
  PORT: String(API_PORT),
  DATABASE_URL: DB_URL,
  TEST_DATABASE_URL: DB_URL,
  FRONTEND_URL: WEB,
  JWT_SECRET: 'perf-only-secret-not-for-production',
  OPENAI_API_KEY: 'sk-mock-perf',
  OPENAI_BASE_URL: `${MOCK}/v1`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const children = [];
function start(name, cmd, args, opts = {}) {
  const log = fs.openSync(path.join(outDir, `fe-${name}.log`), 'w');
  const c = spawn(cmd, args, { env, stdio: ['ignore', log, log], ...opts });
  children.push(c);
  return c;
}
const cleanup = () => { for (const c of children) if (c.exitCode === null) c.kill(); };
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
async function waitFor(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await sleep(300);
  }
  throw new Error(`timed out waiting for ${url}`);
}

// ---------- minimal CDP client ----------
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result);
      } else if (msg.method) {
        for (const h of this.handlers.get(msg.method) ?? []) h(msg.params);
      }
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    return new Cdp(ws);
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method, fn) { (this.handlers.get(method) ?? this.handlers.set(method, []).get(method)).push(fn); }
  once(method, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), timeout);
      const fn = (p) => { clearTimeout(t); this.handlers.set(method, this.handlers.get(method).filter((f) => f !== fn)); resolve(p); };
      this.on(method, fn);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
}

// ---------- setup ----------
start('mock-openai', process.execPath, [path.join(root, 'perf', 'mock-openai.mjs')]);
await waitFor(`${MOCK}/__stats`);
const mainJs = ['dist/src/main.js', 'dist/main.js'].find((p) => fs.existsSync(path.join(backendDir, p)));
if (!mainJs) throw new Error('backend not built: run perf/backend/run.mjs first');
start('backend', process.execPath, [mainJs], { cwd: backendDir });
await waitFor(`${API}/health`);

console.log('> build frontend (VITE_API_URL=' + API + ')');
const b = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', feDist, '--emptyOutDir'], {
  cwd: frontendDir, env: { ...env, NODE_ENV: 'production', VITE_API_URL: API }, stdio: 'inherit',
});
if (b.status !== 0) throw new Error('frontend build failed');

// Bundle sizes (raw + gzip) by type.
const bundle = fs.readdirSync(path.join(feDist, 'assets')).map((f) => {
  const buf = fs.readFileSync(path.join(feDist, 'assets', f));
  const ext = path.extname(f).slice(1);
  const type = ext === 'js' ? 'JavaScript' : ext === 'css' ? 'CSS' : /woff2?/.test(ext) ? 'Fonts' : 'Other';
  return { file: f, type, raw: buf.length, gzip: ['js', 'css'].includes(ext) ? zlib.gzipSync(buf, { level: 9 }).length : buf.length };
});

start('preview', process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', feDist, '--port', String(WEB_PORT), '--strictPort'], { cwd: frontendDir });
await waitFor(WEB);

const login = await (await fetch(`${API}/api/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'demo@astro.test', password: 'Demo1234!' }),
})).json();
const [store] = await (await fetch(`${API}/api/stores`, { headers: { authorization: `Bearer ${login.token}` } })).json();

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-perf-chrome-'));
start('chrome', CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--window-size=1440,900',
  '--enable-precise-memory-info', '--js-flags=--expose-gc', 'about:blank',
]);
await waitFor(`http://127.0.0.1:${CDP_PORT}/json/version`);
const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
const cdp = await Cdp.connect(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
const chromeVersion = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).json()).Browser;

await cdp.send('Page.enable');
await cdp.send('Network.enable');
await cdp.send('Performance.enable', { timeDomain: 'timeTicks' });
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

// In-flight request tracking for "network idle".
let inflight = 0, lastNet = Date.now();
cdp.on('Network.requestWillBeSent', () => { inflight++; lastNet = Date.now(); });
const done = () => { inflight = Math.max(0, inflight - 1); lastNet = Date.now(); };
cdp.on('Network.loadingFinished', done);
cdp.on('Network.loadingFailed', done);
async function networkIdle(quietMs = 500, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (inflight === 0 && Date.now() - lastNet >= quietMs) return; await sleep(50); }
}

// Web-vitals collectors, installed before any page script runs.
await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__perf = { fcp: 0, lcp: 0, cls: 0, longTasks: [] };
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') __perf.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) __perf.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) __perf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) __perf.longTasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
` });

async function metrics() {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

const PROFILES = {
  desktop: { label: 'Desktop (no throttling)', cpu: 1, net: null },
  mobile: { label: 'Mid-range phone (4x CPU, Slow 4G)', cpu: 4, net: { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 } },
};
async function applyProfile(p) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
  await cdp.send('Network.emulateNetworkConditions', p.net
    ? { offline: false, ...p.net }
    : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}

async function setSession(loggedIn) {
  await cdp.send('Page.navigate', { url: `${WEB}/login` });
  await sleep(300);
  await cdp.eval(loggedIn
    ? `localStorage.setItem('astro.token', ${JSON.stringify(login.token)}); localStorage.setItem('astro.storeId', ${JSON.stringify(store.id)}); true`
    : `localStorage.clear(); true`);
}

const ROUTES = [
  { path: '/login', name: 'Login', auth: false },
  { path: '/app', name: 'Overview', auth: true },
  { path: '/app/products', name: 'Products', auth: true },
  { path: '/app/orders', name: 'Orders', auth: true },
  { path: '/app/conversations', name: 'Conversations', auth: true },
  { path: '/app/playground', name: 'Playground', auth: true },
  { path: '/app/settings', name: 'Settings', auth: true },
];

// ---------- 1. cold page loads ----------
const pageLoads = [];
for (const [pid, profile] of Object.entries(PROFILES)) {
  await applyProfile(profile);
  for (const route of ROUTES) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
      await setSession(route.auth);
      await cdp.send('Network.clearBrowserCache');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
      const loaded = cdp.once('Page.loadEventFired', 60000);
      await cdp.send('Page.navigate', { url: WEB + route.path });
      await loaded;
      await networkIdle(600);
      await sleep(500);
      // Performance.getMetrics counters are per document and restart on navigation,
      // so the values read now cover exactly this page load.
      const after = await metrics();
      const v = await cdp.eval(`(() => {
        const n = performance.getEntriesByType('navigation')[0];
        const res = performance.getEntriesByType('resource');
        const tbt = __perf.longTasks.reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
        return { ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd, fcp: __perf.fcp, lcp: __perf.lcp, cls: __perf.cls,
          tbt, longTasks: __perf.longTasks.length, requests: res.length + 1,
          transferKB: (res.reduce((a, r) => a + (r.transferSize || 0), 0) + (n.transferSize || 0)) / 1024,
          apiRequests: res.filter(r => r.name.startsWith(${JSON.stringify(API)})).length,
          domNodes: document.getElementsByTagName('*').length };
      })()`);
      runs.push({
        ...v,
        jsHeapMB: after.JSHeapUsedSize / 2 ** 20,
        scriptMs: after.ScriptDuration * 1000,
        layoutMs: after.LayoutDuration * 1000,
        styleMs: after.RecalcStyleDuration * 1000,
        taskMs: after.TaskDuration * 1000,
        layouts: after.LayoutCount,
        styleRecalcs: after.RecalcStyleCount,
      });
    }
    const keys = Object.keys(runs[0]);
    const row = { profile: pid, route: route.name, path: route.path, ...Object.fromEntries(keys.map((k) => [k, median(runs.map((r) => r[k]))])) };
    pageLoads.push(row);
    console.log(`[${pid}] ${route.name.padEnd(13)} FCP ${row.fcp.toFixed(0)} ms  LCP ${row.lcp.toFixed(0)} ms  TBT ${row.tbt.toFixed(0)} ms  script ${row.scriptMs.toFixed(0)} ms  heap ${row.jsHeapMB.toFixed(1)} MB`);
  }
}
await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });

// ---------- 2. SPA navigation + memory/CPU over repeated cycles ----------
await applyProfile(PROFILES.desktop);
await setSession(true);
{
  const l = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: `${WEB}/app` });
  await l; await networkIdle(600);
}
const NAV = ROUTES.filter((r) => r.auth).map((r) => r.path);
async function clickNav(p) {
  // Click the sidebar NavLink, then wait until the DOM is quiet (rendered + data loaded).
  return cdp.eval(`new Promise((resolve) => {
    const a = [...document.querySelectorAll('a[href]')].find(a => a.getAttribute('href') === ${JSON.stringify(p)});
    if (!a) return resolve(-1);
    const t0 = performance.now(); let last = t0;
    const mo = new MutationObserver(() => { last = performance.now(); });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    a.click();
    const check = () => { if (performance.now() - last > 300) { mo.disconnect(); resolve(last - t0); } else setTimeout(check, 50); };
    setTimeout(check, 50);
  })`);
}
const spaNav = Object.fromEntries(NAV.map((p) => [p, []]));
const memory = [];
const cpuTimeline = [];
let m0 = await metrics();
const tStart = Date.now();
const sampler = setInterval(async () => {
  try {
    const m = await metrics();
    const dt = (m.Timestamp - m0.Timestamp) || 1;
    cpuTimeline.push({ t: (Date.now() - tStart) / 1000, busyPct: Math.min(100, ((m.TaskDuration - m0.TaskDuration) / dt) * 100), scriptPct: Math.min(100, ((m.ScriptDuration - m0.ScriptDuration) / dt) * 100), heapMB: m.JSHeapUsedSize / 2 ** 20, nodes: m.Nodes });
    m0 = m;
  } catch {}
}, 250);
for (let cycle = 0; cycle <= CYCLES; cycle++) {
  for (const p of NAV) {
    const ms = await clickNav(p);
    if (cycle > 0) spaNav[p].push(ms); // cycle 0 = warm-up (first fetch of each page's data)
  }
  await cdp.send('HeapProfiler.collectGarbage');
  const m = await metrics();
  memory.push({ cycle, heapMB: m.JSHeapUsedSize / 2 ** 20, totalHeapMB: m.JSHeapTotalSize / 2 ** 20, nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents });
}
clearInterval(sampler);
const spaNavigation = NAV.map((p) => ({ route: ROUTES.find((r) => r.path === p).name, p50: median(spaNav[p]), max: Math.max(...spaNav[p]) }));
console.log('SPA nav settle p50:', spaNavigation.map((s) => `${s.route} ${s.p50.toFixed(0)}ms`).join(', '));
console.log(`heap after GC: cycle 0 ${memory[0].heapMB.toFixed(2)} MB -> cycle ${CYCLES} ${memory.at(-1).heapMB.toFixed(2)} MB; nodes ${memory[0].nodes} -> ${memory.at(-1).nodes}`);

// ---------- 3. scroll smoothness (frame times) ----------
const scroll = [];
for (const [pid, profile] of Object.entries(PROFILES)) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  for (const p of ['/app', '/app/products', '/app/orders']) {
    await clickNav(p);
    await sleep(500);
    await cdp.eval(`(() => { window.scrollTo(0, 0); window.__frames = []; let last = performance.now();
      const f = (t) => { __frames.push(t - last); last = t; if (__frames.length < 100000) window.__raf = requestAnimationFrame(f); }; window.__raf = requestAnimationFrame(f); return true; })()`);
    for (let i = 0; i < 3; i++) {
      await cdp.send('Input.synthesizeScrollGesture', { x: 720, y: 450, yDistance: -1200, speed: 1600, repeatCount: 0 });
      await cdp.send('Input.synthesizeScrollGesture', { x: 720, y: 450, yDistance: 1200, speed: 1600, repeatCount: 0 });
    }
    const frames = await cdp.eval(`(() => { cancelAnimationFrame(__raf); return __frames.slice(2); })()`);
    const s = [...frames].sort((a, b) => a - b);
    const total = frames.reduce((a, b) => a + b, 0);
    scroll.push({ profile: pid, route: ROUTES.find((r) => r.path === p).name, frames: frames.length,
      fps: (frames.length / total) * 1000, p95FrameMs: s[Math.floor(s.length * 0.95)] ?? 0,
      jankPct: (frames.filter((f) => f > 25).length / Math.max(1, frames.length)) * 100,
      scrollHeight: await cdp.eval('document.scrollingElement.scrollHeight') });
  }
}
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
console.log('scroll fps:', scroll.map((s) => `${s.profile}/${s.route} ${s.fps.toFixed(0)}`).join(', '));

// ---------- 4. playground: send -> reply rendered, realistic OpenAI latency ----------
await fetch(`${MOCK}/__config`, { method: 'POST', body: JSON.stringify({ embedMs: 150, chatMs: 900 }) });
await clickNav('/app/playground');
await sleep(500);
const QUESTIONS = ['lal panjabi ache?', 'jamdani saree price koto', 'cotton kurti for eid', 'blue shirt L size', 'wedding saree', 'black shoes 42'];
const playground = [];
for (let i = 0; i < (QUICK ? 3 : 12); i++) {
  const q = QUESTIONS[i % QUESTIONS.length];
  const ms = await cdp.eval(`new Promise((resolve) => {
    const input = document.getElementById('pg-input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, ${JSON.stringify(q)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const count = () => document.querySelectorAll('li[data-role="assistant"]').length;
    const n0 = count();
    setTimeout(() => {
      const t0 = performance.now();
      input.form.requestSubmit();
      const tick = () => count() > n0 ? requestAnimationFrame(() => resolve(performance.now() - t0)) : setTimeout(tick, 10);
      tick();
    }, 50);
  })`);
  playground.push({ i: i + 1, ms });
  await sleep(300);
}
await fetch(`${MOCK}/__config`, { method: 'POST', body: JSON.stringify({ embedMs: 0, chatMs: 0 }) });
console.log('playground send->reply ms:', playground.map((p) => p.ms.toFixed(0)).join(', '));

const result = {
  generatedAt: new Date().toISOString(), quick: QUICK, runsPerPage: RUNS, cycles: CYCLES,
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memGB: +(os.totalmem() / 2 ** 30).toFixed(1), browser: chromeVersion },
  profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, v.label])),
  bundle, pageLoads, spaNavigation, memory, cpuTimeline, scroll, playground,
};
fs.writeFileSync(path.join(outDir, 'frontend.json'), JSON.stringify(result));
console.log('wrote perf/results/frontend.json');
await cdp.send('Browser.close').catch(() => {});
cleanup();
fs.rmSync(profileDir, { recursive: true, force: true });
process.exit(0);
