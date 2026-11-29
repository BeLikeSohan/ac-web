// Builds perf/report/index.html from perf/results/{backend,frontend}.json.
// Usage: node perf/report/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = path.resolve(here, '../results');
const be = JSON.parse(fs.readFileSync(path.join(results, 'backend.json'), 'utf8'));
const fe = JSON.parse(fs.readFileSync(path.join(results, 'frontend.json'), 'utf8'));

// Shrink samples: relative seconds, 1-decimal rounding; keeps the page small.
const t0 = be.samples[0].t;
const r1 = (x) => Math.round(x * 10) / 10;
const samples = be.samples.map((s) => [r1((s.t - t0) / 1000), r1(s.cpu), r1(s.rss / 2 ** 20), r1(s.heapUsed / 2 ** 20), r1(s.eldP99)]);
const phases = be.scenarios.map((s) => ({ id: s.id, label: s.label, c: s.concurrency, from: r1((s.startedAt - t0) / 1000), to: r1((s.endedAt - t0) / 1000) }));
const scen = be.scenarios.map(({ perSecond, firstError, startedAt, endedAt, ...s }) => {
  const inPhase = be.samples.filter((x) => x.t >= startedAt && x.t <= endedAt);
  const avg = (f) => (inPhase.length ? inPhase.reduce((a, x) => a + f(x), 0) / inPhase.length : 0);
  const max = (f) => (inPhase.length ? Math.max(...inPhase.map(f)) : 0);
  return { ...s, cpuAvg: avg((x) => x.cpu), cpuMax: max((x) => x.cpu), rssMax: max((x) => x.rss) / 2 ** 20, heapMax: max((x) => x.heapUsed) / 2 ** 20, eldP99: max((x) => x.eldP99) };
});
const data = {
  backend: { generatedAt: be.generatedAt, machine: be.machine, dataset: be.dataset, mockCalls: be.mockCalls, phases, samples, scenarios: scen },
  frontend: fe,
};

const tpl = fs.readFileSync(path.join(here, 'template.html'), 'utf8');
// findings.json: [[severity 'good'|'warn'|'crit', title, html body], ...], written by hand from the results.
const findingsFile = path.join(here, 'findings.json');
const findings = fs.existsSync(findingsFile) ? fs.readFileSync(findingsFile, 'utf8') : '[]';
const html = tpl.replace('/*__DATA__*/null', () => JSON.stringify(data)).replace('/*__FINDINGS__*/[]', () => findings);
fs.writeFileSync(path.join(here, 'index.html'), html);
console.log(`wrote perf/report/index.html (${(html.length / 1024).toFixed(0)} KB)`);
