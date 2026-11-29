// Writes report-ready figures to perf/report/figures/: one .svg and one .png (3x) per chart.
// Sized for a Google Docs page with 1" margins (6.5 in = 624 px content width): each figure is
// 640 px wide, so it inserts at roughly 1:1 and 11 px labels print at about 8 pt.
// Google Docs cannot insert SVG, so use the PNGs there; the SVGs are for editing or LaTeX/Word.
// Usage: node perf/report/figures.mjs   (needs results from perf/backend + perf/frontend runs)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = path.resolve(here, '../results');
const outDir = path.join(here, 'figures');
fs.mkdirSync(outDir, { recursive: true });
const be = JSON.parse(fs.readFileSync(path.join(results, 'backend.json'), 'utf8'));
const fe = JSON.parse(fs.readFileSync(path.join(results, 'frontend.json'), 'utf8'));

// ---------- style (print, light background) ----------
const C = { s1: '#2a78d6', s2: '#eb6834', s3: '#1baf7a', s4: '#6250d6', ink: '#16181c', ink2: '#4a4f57', ink3: '#737a84', grid: '#e6e8eb', axis: '#b9bec5', band: '#eef2f8', band2: '#f6f8fb', ref: '#8a9099' };
const FONT = "Arial, Helvetica, 'Liberation Sans', sans-serif";
const W = 640;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (x, d = 0) => Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const textW = (s, size) => String(s).length * size * 0.56;
// Round tick step (1, 2, 2.5, 5 x 10^n) giving about `count` intervals; axis ends on a tick.
function niceTicks(max, count = 4, min = 0) {
  const raw = (max - min) / count || 1;
  const p = 10 ** Math.floor(Math.log10(raw)), n = raw / p;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  const ticks = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-6; v += step) ticks.push(+v.toFixed(10));
  if (ticks.at(-1) < max - 1e-9) ticks.push(+(ticks.at(-1) + step).toFixed(10));
  return { ticks, step, max: ticks.at(-1) };
}
const decimals = (step) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);
function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
const T = (x, y, s, { size = 11, fill = C.ink3, anchor = 'start', weight = 400, extra = '' } = {}) =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}" ${extra}>${esc(s)}</text>`;

// Frame: title, subtitle, legend row, then plot area. Returns { top, parts } for the plot to fill.
function frame({ title, subtitle, legend = [], H }) {
  const parts = [`<rect width="${W}" height="${H}" fill="#ffffff"/>`];
  parts.push(T(16, 26, title, { size: 15, fill: C.ink, weight: 700 }));
  let y = 26;
  if (subtitle) { y += 18; parts.push(T(16, y, subtitle, { size: 11.5, fill: C.ink2 })); }
  if (legend.length) {
    y += 22; let x = 16;
    for (const [name, color, kind] of legend) {
      if (kind === 'dash') parts.push(`<line x1="${x}" x2="${x + 16}" y1="${y - 4}" y2="${y - 4}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="4 3"/>`);
      else if (kind === 'sq') parts.push(`<rect x="${x}" y="${y - 9}" width="10" height="10" rx="2" fill="${color}"/>`);
      else parts.push(`<rect x="${x}" y="${y - 5.5}" width="16" height="3" rx="1.5" fill="${color}"/>`);
      const lx = x + (kind === 'sq' ? 15 : 21);
      parts.push(T(lx, y, name, { size: 11, fill: C.ink2 }));
      x = lx + textW(name, 11) + 18;
    }
  }
  return { top: y + 14, parts };
}
const wrap = (H, parts) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">\n${parts.join('\n')}\n</svg>\n`;

function yAxis(parts, { m, yt, unit, Y }) {
  yt.ticks.forEach((v, i) => {
    parts.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${i ? C.grid : C.axis}" stroke-width="1"/>`);
    parts.push(T(m.l - 7, Y(v) + 4, fmt(v, decimals(yt.step)) + unit, { anchor: 'end' }));
  });
}

function lineChart({ title, subtitle, series, H = 330, yUnit = '', yMax, xFmt, bands = [], ref, area = false, xTickVals, xLabel, legend = true, dots }) {
  const f = frame({ title, subtitle, legend: legend ? [...series.map((s) => [s.name, s.color]), ...(ref ? [[ref.label, C.ref, 'dash']] : [])] : [], H });
  const top = f.top + (bands.length ? 26 : 4);
  const m = { l: 58, r: 18, b: xLabel ? 44 : 30 };
  const xs = series.flatMap((s) => s.pts.map((p) => p[0]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yt = niceTicks(yMax ?? Math.max(...series.flatMap((s) => s.pts.map((p) => p[1])), ref?.y ?? 0) * 1.05);
  const ymax = yt.max;
  const X = (x) => m.l + ((x - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const Y = (y) => H - m.b - (Math.min(y, ymax) / ymax) * (H - top - m.b);
  const p = f.parts;
  // Phase bands with labels on two staggered rows so neighbours don't collide.
  let lastEnd = [-1e9, -1e9];
  bands.forEach((b, i) => {
    p.push(`<rect x="${X(b.from).toFixed(1)}" y="${top}" width="${Math.max(1, X(b.to) - X(b.from)).toFixed(1)}" height="${(H - top - m.b).toFixed(1)}" fill="${i % 2 ? C.band2 : C.band}"/>`);
    const cx = (X(b.from) + X(b.to)) / 2, w = textW(b.short, 9);
    for (const row of [0, 1]) {
      if (cx - w / 2 > lastEnd[row] + 3) { p.push(T(cx, top - 6 - row * 12, b.short, { size: 9, anchor: 'middle', fill: C.ink3 })); lastEnd[row] = cx + w / 2; break; }
    }
  });
  yAxis(p, { m, yt, unit: yUnit, Y });
  const xv = xTickVals ?? niceTicks(x1, 6, x0).ticks.filter((v) => v <= x1 + 1e-9);
  for (const v of xv) {
    p.push(`<line x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${H - m.b}" y2="${H - m.b + 4}" stroke="${C.axis}"/>`);
    p.push(T(X(v), H - m.b + 16, xFmt(v), { anchor: 'middle' }));
  }
  if (xLabel) p.push(T((m.l + W - m.r) / 2, H - 8, xLabel, { anchor: 'middle', fill: C.ink2 }));
  if (ref) p.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(ref.y).toFixed(1)}" y2="${Y(ref.y).toFixed(1)}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
  for (const s of series) {
    const d = s.pts.map((q, i) => `${i ? 'L' : 'M'}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join('');
    if (area) p.push(`<path d="${d}L${X(s.pts.at(-1)[0]).toFixed(1)},${Y(0)}L${X(s.pts[0][0]).toFixed(1)},${Y(0)}Z" fill="${s.color}" fill-opacity="0.12"/>`);
    p.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.pts.length > 200 ? 1.4 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
    if (dots ?? s.pts.length <= 30) for (const q of s.pts) p.push(`<circle cx="${X(q[0]).toFixed(1)}" cy="${Y(q[1]).toFixed(1)}" r="3.5" fill="${s.color}" stroke="#ffffff" stroke-width="1.5"/>`);
  }
  return wrap(H, p);
}

function barChart({ title, subtitle, cats, series, H = 330, yUnit = '', d = 0, ref, yMax, labels = true }) {
  const f = frame({ title, subtitle, legend: [...series.map((s) => [s.name, s.color, 'sq']), ...(ref ? [[ref.label, C.ref, 'dash']] : [])], H });
  const top = f.top + 8, m = { l: 58, r: 14, b: 34 };
  const vmax = Math.max(...series.flatMap((s) => s.values), ref?.y ?? 0);
  const yt = niceTicks(yMax ?? vmax * 1.12);
  const ymax = yt.max;
  const Y = (y) => H - m.b - (Math.min(y, ymax) / ymax) * (H - top - m.b);
  const p = f.parts;
  yAxis(p, { m, yt, unit: yUnit, Y });
  if (ref) p.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${Y(ref.y).toFixed(1)}" y2="${Y(ref.y).toFixed(1)}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
  const gw = (W - m.l - m.r) / cats.length, gap = 2;
  const bw = Math.min(34, (gw * 0.74 - gap * (series.length - 1)) / series.length);
  cats.forEach((c, ci) => {
    const gx = m.l + gw * ci + (gw - (bw * series.length + gap * (series.length - 1))) / 2;
    series.forEach((s, si) => {
      const v = s.values[ci], x = gx + si * (bw + gap), y = Y(v), h = Math.max(0, Y(0) - y), r = Math.min(3, bw / 2, h);
      p.push(`<path d="M${x.toFixed(1)},${Y(0).toFixed(1)}V${(y + r).toFixed(1)}Q${x.toFixed(1)},${y.toFixed(1)} ${(x + r).toFixed(1)},${y.toFixed(1)}H${(x + bw - r).toFixed(1)}Q${(x + bw).toFixed(1)},${y.toFixed(1)} ${(x + bw).toFixed(1)},${(y + r).toFixed(1)}V${Y(0).toFixed(1)}Z" fill="${s.color}"/>`);
      if (labels && bw >= 14) p.push(T(x + bw / 2, y - 4, fmt(v, d), { size: bw < 22 ? 8.5 : 9.5, anchor: 'middle', fill: C.ink2, extra: 'stroke="#ffffff" stroke-width="3" paint-order="stroke"' }));
    });
    p.push(T(m.l + gw * ci + gw / 2, H - m.b + 16, c, { anchor: 'middle', fill: C.ink2 }));
  });
  return wrap(H, p);
}

// ---------- data ----------
const t0 = be.samples[0].t;
const S = be.samples.map((s) => ({ t: (s.t - t0) / 1000, cpu: s.cpu, rss: s.rss / 2 ** 20, heap: s.heapUsed / 2 ** 20, eld: s.eldP99 }));
const SHORT = { product_create: 'create', health: 'health', dashboard_reads: 'reads', search: 'search', login: 'login', soak: 'soak' };
const bands = be.scenarios.map((s) => ({ from: (s.startedAt - t0) / 1000, to: (s.endedAt - t0) / 1000, short: SHORT[s.id] ?? (s.id.startsWith('chat_real') ? `AI×${s.concurrency}` : `c${s.concurrency}`) }));
const secs = (x) => `${fmt(x)} s`;
const ladder = be.scenarios.filter((s) => /^chat_c\d+$/.test(s.id));
const real = be.scenarios.filter((s) => s.id.startsWith('chat_real'));
const sc = Object.fromEntries(be.scenarios.map((s) => [s.id, s]));
const pct = [['p50', C.s1, 'p50'], ['p95', C.s2, 'p95'], ['p99', C.s3, 'p99']];
const bandNote = 'Bands: c1–c100 = chat with instant AI; AI×N = chat with realistic AI latency';
const routes = [...new Set(fe.pageLoads.map((p) => p.route))];
const pl = (prof, k) => routes.map((r) => fe.pageLoads.find((p) => p.profile === prof && p.route === r)[k]);
const soakPh = bands[be.scenarios.findIndex((s) => s.id === 'soak')];
const soakS = S.filter((s) => s.t >= soakPh.from && s.t <= soakPh.to);
const types = ['JavaScript', 'CSS', 'Fonts'];
const sumT = (t, k) => fe.bundle.filter((b) => b.type === t).reduce((a, b) => a + b[k], 0) / 1024;
const fr = [...new Set(fe.scroll.map((s) => s.route))];

const figures = [
  ['01-backend-cpu', 'Backend CPU usage during the load test', lineChart({ title: 'Backend CPU usage during the load test', subtitle: `% of one CPU core, sampled every 250 ms. ${bandNote}.`, series: [{ name: 'CPU', color: C.s1, pts: S.map((s) => [s.t, s.cpu]) }], legend: false, yUnit: '%', bands, area: true, xFmt: secs, H: 330 })],
  ['02-backend-memory', 'Backend memory during the load test', lineChart({ title: 'Backend memory during the load test', subtitle: bandNote, series: [{ name: 'RSS (total process memory)', color: C.s1, pts: S.map((s) => [s.t, s.rss]) }, { name: 'JS heap used', color: C.s2, pts: S.map((s) => [s.t, s.heap]) }], yUnit: ' MB', bands, xFmt: secs, H: 340 })],
  ['03-backend-event-loop-delay', 'Backend event-loop delay', lineChart({ title: 'Backend event-loop delay', subtitle: 'p99 delay per 250 ms window. Lower is better; under 50 ms is not noticeable.', series: [{ name: 'Event-loop delay p99', color: C.s4, pts: S.map((s) => [s.t, s.eld]) }], legend: false, yUnit: ' ms', bands, xFmt: secs, H: 300 })],
  ['04-chat-throughput-vs-concurrency', 'Chat throughput vs concurrency', lineChart({ title: 'Chat throughput vs concurrency', subtitle: 'Messages processed per second, OpenAI mock answering instantly (backend ceiling).', series: [{ name: 'Throughput', color: C.s1, pts: ladder.map((s) => [s.concurrency, s.rps]) }], legend: false, yUnit: '/s', xFmt: (x) => fmt(x), xLabel: 'Concurrent chat sessions', H: 300 })],
  ['05-chat-latency-vs-concurrency', 'Chat latency vs concurrency', lineChart({ title: 'Chat latency vs concurrency', subtitle: 'Response time percentiles, OpenAI mock answering instantly.', series: pct.map(([n, c, k]) => ({ name: n, color: c, pts: ladder.map((s) => [s.concurrency, s[k]]) })), yUnit: ' ms', xFmt: (x) => fmt(x), xLabel: 'Concurrent chat sessions', H: 320 })],
  ['06-chat-latency-realistic-ai', 'End-to-end chat latency with realistic AI timing', barChart({ title: 'End-to-end chat latency with realistic AI timing', subtitle: 'Mock OpenAI: 150 ms per embedding + 900 ms per LLM reply (±20%).', cats: real.map((s) => `${s.concurrency} concurrent`), series: pct.map(([n, c, k]) => ({ name: n, color: c, values: real.map((s) => s[k] / 1000) })), yUnit: ' s', d: 2, ref: { y: 2.5, label: '2.5 s target' }, H: 320 })],
  ['07-latency-by-endpoint', 'Latency by endpoint', barChart({ title: 'Latency by endpoint', subtitle: 'Response time percentiles under load (concurrency 10–50).', cats: ['health', 'dashboard_reads', 'product_create', 'search', 'login'].map((id) => ({ health: 'Health', dashboard_reads: 'Dashboard reads', product_create: 'Create product', search: 'Search', login: 'Login' })[id]), series: pct.map(([n, c, k]) => ({ name: n, color: c, values: ['health', 'dashboard_reads', 'product_create', 'search', 'login'].map((id) => sc[id][k]) })), yUnit: ' ms', H: 320 })],
  ['08-soak-memory', 'Backend memory during a 90-second soak test', lineChart({ title: 'Backend memory during a 90-second soak test', subtitle: `${fmt(sc.soak.requests)} chat messages at 20 concurrent sessions.`, series: [{ name: 'RSS', color: C.s1, pts: soakS.map((s) => [s.t - soakS[0].t, s.rss]) }, { name: 'JS heap used', color: C.s2, pts: soakS.map((s) => [s.t - soakS[0].t, s.heap]) }], yUnit: ' MB', xFmt: secs, H: 300 })],
  ['09-frontend-lcp', 'Largest Contentful Paint by page', barChart({ title: 'Largest Contentful Paint by page', subtitle: 'Cold-cache load, median of 3 runs. Phone = 4x CPU throttling + Slow 4G.', cats: routes, series: [{ name: 'Desktop', color: C.s1, values: pl('desktop', 'lcp').map((v) => v / 1000) }, { name: 'Phone', color: C.s2, values: pl('mobile', 'lcp').map((v) => v / 1000) }], yUnit: ' s', d: 1, ref: { y: 2.5, label: 'Good LCP (< 2.5 s)' }, H: 320 })],
  ['10-frontend-script-time', 'Main-thread JavaScript time during page load', barChart({ title: 'Main-thread JavaScript time during page load', subtitle: 'Script execution per cold page load, median of 3 runs.', cats: routes, series: [{ name: 'Desktop', color: C.s1, values: pl('desktop', 'scriptMs') }, { name: 'Phone (4x CPU)', color: C.s2, values: pl('mobile', 'scriptMs') }], yUnit: ' ms', H: 320 })],
  ['11-frontend-bundle-size', 'Dashboard bundle size by asset type', barChart({ title: 'Dashboard bundle size by asset type', subtitle: 'Production build. Gzip is what is sent over the network.', cats: types, series: [{ name: 'Raw', color: C.s1, values: types.map((t) => sumT(t, 'raw')) }, { name: 'Gzip', color: C.s2, values: types.map((t) => sumT(t, 'gzip')) }], yUnit: ' KB', H: 300 })],
  ['12-frontend-heap-after-load', 'JS heap after page load', barChart({ title: 'JS heap after page load', subtitle: 'JavaScript memory in use right after each page finished loading.', cats: routes, series: [{ name: 'Desktop', color: C.s1, values: pl('desktop', 'jsHeapMB') }, { name: 'Phone', color: C.s2, values: pl('mobile', 'jsHeapMB') }], yUnit: ' MB', d: 1, H: 300 })],
  ['13-frontend-leak-heap', 'Memory leak check: JS heap per navigation cycle', lineChart({ title: 'Memory leak check: JS heap per navigation cycle', subtitle: 'Heap after forced GC; each cycle visits all 6 dashboard pages. Cycle 0 = warm-up.', series: [{ name: 'JS heap after GC', color: C.s1, pts: fe.memory.map((x) => [x.cycle, x.heapMB]) }], legend: false, yUnit: ' MB', yMax: Math.max(...fe.memory.map((x) => x.heapMB)) * 1.3, xFmt: (x) => fmt(x), xTickVals: [0, 3, 6, 9, 12, 15], xLabel: 'Navigation cycle', H: 290 })],
  ['14-frontend-leak-dom-nodes', 'Memory leak check: DOM nodes per navigation cycle', lineChart({ title: 'Memory leak check: DOM nodes per navigation cycle', subtitle: 'DOM node count after forced GC. A flat line means unmounted pages are released.', series: [{ name: 'DOM nodes', color: C.s3, pts: fe.memory.map((x) => [x.cycle, x.nodes]) }], legend: false, yMax: Math.max(...fe.memory.map((x) => x.nodes)) * 1.3, xFmt: (x) => fmt(x), xTickVals: [0, 3, 6, 9, 12, 15], xLabel: 'Navigation cycle', H: 290 })],
  ['15-frontend-main-thread-cpu', 'Browser main-thread CPU while navigating', lineChart({ title: 'Browser main-thread CPU while navigating', subtitle: 'Share of each 250 ms window the main thread was busy, clicking through all pages repeatedly.', series: [{ name: 'Main thread busy (all tasks)', color: C.s1, pts: fe.cpuTimeline.map((x) => [x.t, x.busyPct]) }, { name: 'JavaScript only', color: C.s2, pts: fe.cpuTimeline.map((x) => [x.t, x.scriptPct]) }], dots: false, yUnit: '%', yMax: 100, xFmt: secs, H: 300 })],
  ['16-frontend-scroll-fps', 'Scrolling frame rate', barChart({ title: 'Scrolling frame rate', subtitle: 'Frames per second during synthetic scroll gestures (headless Chrome, 144 Hz).', cats: fr, series: [{ name: 'Desktop', color: C.s1, values: fr.map((r) => fe.scroll.find((s) => s.profile === 'desktop' && s.route === r).fps) }, { name: 'Phone (4x CPU)', color: C.s2, values: fr.map((r) => fe.scroll.find((s) => s.profile === 'mobile' && s.route === r).fps) }], yUnit: ' fps', ref: { y: 60, label: '60 fps' }, yMax: 160, H: 290 })],
  ['17-playground-round-trip', 'Playground: send to reply on screen', lineChart({ title: 'Playground: send to reply on screen', subtitle: 'Browser → API → mock AI (150 ms + 900 ms) → DB → React render, per message.', series: [{ name: 'Send → reply rendered', color: C.s1, pts: fe.playground.map((p) => [p.i, p.ms]) }], yUnit: ' ms', ref: { y: 2500, label: '2.5 s target' }, xFmt: (x) => fmt(x), xTickVals: fe.playground.map((p) => p.i), xLabel: 'Message number', H: 290 })],
];

for (const [name, , svg] of figures) fs.writeFileSync(path.join(outDir, `${name}.svg`), svg);
fs.writeFileSync(path.join(outDir, 'CAPTIONS.md'), '# Figure captions\n\n' + figures.map(([n, cap], i) => `- **Figure ${i + 1}** (${n}.png): ${cap}.`).join('\n') + '\n');
console.log(`wrote ${figures.length} SVGs`);

// ---------- PNGs via headless Chrome (3x scale: 1920 px wide) ----------
const CHROME = process.env.CHROME_PATH ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
if (!CHROME) { console.log('Chrome not found: skipped PNGs'); process.exit(0); }
const PORT = 9334;
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-fig-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 50 && !list; i++) { try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
for (const [name, , svg] of figures) {
  const H = Number(svg.match(/height="(\d+)"/)[1]);
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 3, mobile: false });
  await send('Page.setDocumentContent', { frameId: (await send('Page.getFrameTree')).frameTree.frame.id, html: `<html><body style="margin:0;background:#fff">${svg}</body></html>` });
  await sleep(150);
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}
console.log(`wrote ${figures.length} PNGs (${W * 3} px wide) to ${path.relative(process.cwd(), outDir)}`);
ws.close(); chrome.kill();
await sleep(300);
fs.rmSync(prof, { recursive: true, force: true });
process.exit(0);
