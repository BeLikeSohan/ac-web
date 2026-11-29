// Small helpers shared by the backend perf harness: closed-loop load generator + stats.
import { performance } from 'node:perf_hooks';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

export function summarize(latencies, errors, durationMs) {
  const s = [...latencies].sort((a, b) => a - b);
  const total = s.length + errors;
  return {
    requests: total,
    ok: s.length,
    errors,
    errorRate: total ? errors / total : 0,
    rps: (s.length / durationMs) * 1000,
    mean: s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0,
    p50: percentile(s, 50),
    p90: percentile(s, 90),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: s.length ? s[s.length - 1] : 0,
  };
}

/**
 * Runs `concurrency` virtual users for `durationMs`; each loops `makeRequest(vu, iter)`
 * which must return { url, init }. A non-2xx status counts as an error.
 * Also returns per-second buckets (throughput + p95) for timeline charts.
 */
export async function runLoad({ concurrency, durationMs, makeRequest }) {
  const latencies = [];
  const timeline = new Map(); // second -> {n, errors, lat[]}
  let errors = 0;
  const firstError = { msg: null };
  const startedWall = Date.now();
  const end = performance.now() + durationMs;

  async function vu(id) {
    for (let iter = 0; performance.now() < end; iter++) {
      const { url, init } = makeRequest(id, iter);
      const t0 = performance.now();
      let ok = false;
      try {
        const res = await fetch(url, init);
        await res.arrayBuffer();
        ok = res.ok;
        if (!ok && !firstError.msg) firstError.msg = `${res.status} ${url}`;
      } catch (e) {
        if (!firstError.msg) firstError.msg = String(e);
      }
      const ms = performance.now() - t0;
      const sec = Math.floor((Date.now() - startedWall) / 1000);
      const b = timeline.get(sec) ?? { n: 0, errors: 0, lat: [] };
      if (ok) {
        latencies.push(ms);
        b.n++;
        b.lat.push(ms);
      } else {
        errors++;
        b.errors++;
      }
      timeline.set(sec, b);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, i) => vu(i)));
  const actualMs = Date.now() - startedWall;
  const perSecond = [...timeline.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([sec, b]) => {
      const s = b.lat.sort((x, y) => x - y);
      return { sec, rps: b.n, errors: b.errors, p50: percentile(s, 50), p95: percentile(s, 95) };
    });
  return {
    concurrency,
    startedAt: startedWall,
    endedAt: startedWall + actualMs,
    ...summarize(latencies, errors, actualMs),
    firstError: firstError.msg,
    perSecond,
  };
}
