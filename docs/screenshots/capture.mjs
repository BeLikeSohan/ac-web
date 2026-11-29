// Screenshots of every dashboard page with mock data, sized for a Google Docs page.
// API calls are intercepted in headless Chrome (CDP Fetch domain) and answered from mock-api.mjs,
// so no backend or database is needed and the app code is unchanged.
//
// Sizing: 1280x800 CSS px viewport (16:10) rendered at 2x = 2560x1600 px PNGs. Each PNG carries
// 394 DPI metadata so it is exactly 6.5 in wide: the content width of a US Letter or A4 page with
// 1 in margins. Google Docs scales it to the full text width; two fit on one page.
// "-full" variants show the whole page height, capped so they still fit on one page.
//
// Usage: start the dev server (npm --prefix frontend run dev), then
//   node docs/screenshots/capture.mjs [http://localhost:5173] [--dark]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { IMAGE_HOST, imageSvg, route } from './mock-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = (process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:5173').replace(/\/$/, '');
const DARK = process.argv.includes('--dark');
const API = 'http://localhost:3000'; // the frontend's default VITE_API_URL
const W = 1280, H = 800, SCALE = 2;
const DOC_WIDTH_IN = 6.5;
const MAX_FULL_H = Math.floor(W * (9 / 6.5)); // 9 in of usable page height at 6.5 in wide
const CDP_PORT = 9341;
const outDir = path.join(here, DARK ? 'dark' : 'light');
fs.mkdirSync(outDir, { recursive: true });

const CHROME = process.env.CHROME_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));
if (!CHROME) throw new Error('Chrome not found; set CHROME_PATH');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- minimal CDP client ----------
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(m.error.message)) : resolve(m.result);
      } else if (m.method) for (const h of this.handlers.get(m.method) ?? []) h(m.params);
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
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
}

// ---------- PNG: set physical size so the image is exactly DOC_WIDTH_IN wide ----------
function withDpi(png, widthPx) {
  const ppm = Math.round(widthPx / (DOC_WIDTH_IN * 0.0254)); // pixels per metre
  const data = Buffer.alloc(9);
  data.writeUInt32BE(ppm, 0); data.writeUInt32BE(ppm, 4); data.writeUInt8(1, 8);
  const type = Buffer.from('pHYs');
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0); type.copy(chunk, 4); data.copy(chunk, 8);
  chunk.writeUInt32BE(zlib.crc32(Buffer.concat([type, data])) >>> 0, 17);
  // Drop any existing pHYs, then insert ours right after IHDR (8-byte signature + 25-byte IHDR).
  const parts = [png.subarray(0, 33)];
  for (let o = 33; o < png.length;) {
    const len = png.readUInt32BE(o), t = png.toString('latin1', o + 4, o + 8), end = o + 12 + len;
    if (t !== 'pHYs') parts.push(png.subarray(o, end));
    o = end;
  }
  parts.splice(1, 0, chunk);
  return Buffer.concat(parts);
}

// ---------- browser ----------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-shots-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--font-render-hinting=none',
  `--window-size=${W},${H}`, 'about:blank',
], { stdio: 'ignore' });
process.on('exit', () => chrome.kill());

let target;
for (let i = 0; i < 50 && !target; i++) {
  try { target = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
  if (!target) await sleep(200);
}
const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: DARK ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });

// Mock API: answer every request to the API origin, including CORS preflights.
const state = { noStores: false, playgroundStep: 0 };
const cors = [
  { name: 'Access-Control-Allow-Origin', value: WEB },
  { name: 'Access-Control-Allow-Headers', value: 'authorization, content-type' },
  { name: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, PUT, DELETE, OPTIONS' },
];
await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${API}/*`, requestStage: 'Request' }, { urlPattern: `${IMAGE_HOST}/*`, requestStage: 'Request' }] });
cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
  if (request.url.startsWith(IMAGE_HOST)) {
    return cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from(imageSvg(request.url)).toString('base64') });
  }
  if (request.method === 'OPTIONS') return cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: cors });
  const r = route(request.method, request.url, state) ?? { status: 404, body: { error: { message: `No mock for ${request.url}` } } };
  if (r.status === 404) console.warn('  no mock:', request.method, request.url);
  await cdp.send('Fetch.fulfillRequest', {
    requestId,
    responseCode: r.status,
    responseHeaders: [...cors, { name: 'Content-Type', value: 'application/json; charset=utf-8' }],
    body: Buffer.from(JSON.stringify(r.body)).toString('base64'),
  });
});

async function viewport(height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height, deviceScaleFactor: SCALE, mobile: false });
}

async function go(pathname, { loggedIn = true } = {}) {
  await cdp.send('Page.navigate', { url: `${WEB}/__blank` });
  await sleep(300);
  await cdp.eval(`localStorage.clear(); localStorage.setItem('astro.theme', '${DARK ? 'dark' : 'light'}');` +
    (loggedIn ? `localStorage.setItem('astro.token', 'mock-token'); localStorage.setItem('astro.storeId', 'st_demo');` : ''));
  await cdp.send('Page.navigate', { url: `${WEB}${pathname}` });
  for (let i = 0; i < 50; i++) {
    const ready = await cdp.eval(`document.readyState === 'complete' && !!document.querySelector('#root > *')`).catch(() => false);
    if (ready) break;
    await sleep(150);
  }
  await settle();
}

async function settle(ms = 900) {
  await cdp.eval('document.fonts.ready.then(() => true)');
  // Wait until no spinner is on screen, then let entry animations finish.
  for (let i = 0; i < 40; i++) {
    const busy = await cdp.eval(`!!document.querySelector('[role="status"], .animate-spin')`);
    if (!busy) break;
    await sleep(150);
  }
  await sleep(ms);
}

async function shot(name, { full = false } = {}) {
  let height = H;
  if (full) {
    const content = await cdp.eval('Math.ceil(document.documentElement.scrollHeight)');
    if (content <= H + 8) return; // fits already: the normal shot covers it
    height = Math.min(content, MAX_FULL_H);
    await viewport(height);
    await sleep(600);
  }
  await cdp.eval('window.scrollTo(0, 0)');
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(outDir, `${name}${full ? '-full' : ''}.png`);
  fs.writeFileSync(file, withDpi(Buffer.from(data, 'base64'), W * SCALE));
  console.log(`  ${path.relative(process.cwd(), file)}  ${W * SCALE}x${height * SCALE}`);
  if (full) await viewport(H);
}

const click = (selector) => cdp.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ' + ${JSON.stringify(selector)}); el.click(); return true; })()`);
const clickText = (selector, text) => cdp.eval(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})); if (!el) throw new Error('missing ' + ${JSON.stringify(text)}); el.click(); return true; })()`);

// ---------- pages ----------
await viewport(H);
console.log(`Capturing ${DARK ? 'dark' : 'light'} screenshots from ${WEB}`);

await go('/login', { loggedIn: false });
await shot('01-login');

await go('/signup', { loggedIn: false });
await shot('02-signup');

state.noStores = true;
await go('/app');
await shot('03-create-store');
state.noStores = false;

await go('/app');
await sleep(1500); // chart draw-in animation
await shot('04-overview');
await shot('04-overview', { full: true });

await go('/app/products');
await shot('05-products');
await shot('05-products', { full: true });

await go('/app/products?edit=p01');
await shot('06-product-edit');

await go('/app/orders');
await shot('07-orders');

await click('tbody tr');
await settle();
await shot('08-order-detail');

await go('/app/conversations?c=cv01');
await click('label.btn-secondary input[type=checkbox]'); // "Show AI details"
await settle(500);
await shot('09-conversations');

await go('/app/playground');
await shot('10-playground-empty');
for (const text of ['blue panjabi ache?', 'XL ta 2 ta nibo', 'Karim, 01700-000000, Mirpur 2, Dhaka']) {
  await cdp.eval(`document.getElementById('pg-input').focus()`);
  await cdp.send('Input.insertText', { text });
  await clickText('form button[type=submit]', 'Send');
  await settle(700);
}
await cdp.eval(`(() => { const ol = document.querySelector('ol[aria-label="Messages"]'); ol.scrollTop = ol.scrollHeight; return true; })()`);
await sleep(300);
await shot('11-playground-chat');

await go('/app/settings');
await shot('12-settings');
await shot('12-settings', { full: true });

console.log('Done.');
process.exit(0);
