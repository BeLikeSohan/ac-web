import { readFileSync } from 'fs';
import { resolve } from 'path';
import { z } from 'zod';
import { AppConfigService } from '../config/app-config.service';
import { RetrievalService } from '../core/retrieval.service';
import { bootstrap, numberFlag, parseArgs } from './search-common';

const evalFileSchema = z.array(
  z.object({
    query: z.string().min(1),
    lang: z.string().optional(),
    /** SKUs that count as a correct answer; empty = the store doesn't sell it. */
    expected: z.array(z.string()),
    note: z.string().optional(),
  }),
);

const SWEEP = [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75];

/**
 * npm run search:eval [-- --min=0.55 --store=slug --file=path]
 * Runs eval/search-queries.json against the real Gemini API and prints hit@1, hit@3 and
 * out-of-catalog accuracy, plus a threshold sweep to help pick SEARCH_MIN_SIMILARITY.
 */
async function main(): Promise<void> {
  const { flags } = parseArgs(process.argv.slice(2));
  const file = resolve(
    flags.file ?? resolve(__dirname, '../../eval/search-queries.json'),
  );
  const cases = evalFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  const { app, storeId } = await bootstrap(flags.store);
  try {
    const retrieval = app.get(RetrievalService);
    const min = numberFlag(flags, 'min');

    const rows = [];
    for (const c of cases) {
      // Unfiltered vector results (for the sweep) and the real, thresholded call.
      const raw = await retrieval.searchProducts(storeId, c.query, {
        k: 5,
        minSimilarity: 0,
      });
      const real = await retrieval.searchProducts(storeId, c.query, {
        k: 5,
        minSimilarity: min,
      });
      rows.push({ c, raw, real });
    }

    let inCatalog = 0,
      hit1 = 0,
      hit3 = 0,
      outTotal = 0,
      outEmpty = 0;
    for (const { c, real } of rows) {
      const skus = real.map((r) => r.sku);
      const top = real[0];
      let status: string;
      if (c.expected.length === 0) {
        outTotal++;
        const ok = real.length === 0;
        if (ok) outEmpty++;
        status = ok
          ? 'OK  (empty)'
          : `BAD (got ${skus.slice(0, 3).join(', ')})`;
      } else {
        inCatalog++;
        const h1 = !!top && c.expected.includes(top.sku);
        const h3 = skus.slice(0, 3).some((s) => c.expected.includes(s));
        if (h1) hit1++;
        if (h3) hit3++;
        status = h1
          ? 'hit@1'
          : h3
            ? 'hit@3'
            : `MISS (got ${skus.slice(0, 3).join(', ') || 'nothing'})`;
      }
      const sim = top ? top.similarity.toFixed(3) : '  -  ';
      console.log(
        `${status.padEnd(34)} top=${sim}  [${c.lang ?? '?'}] ${c.query}`,
      );
    }

    const pct = (n: number, d: number) =>
      d ? `${n}/${d} (${Math.round((100 * n) / d)}%)` : 'n/a';
    const used = min ?? app.get(AppConfigService).searchMinSimilarity;
    console.log(`\nSEARCH_MIN_SIMILARITY = ${used}`);
    console.log(`hit@1: ${pct(hit1, inCatalog)}`);
    console.log(`hit@3: ${pct(hit3, inCatalog)}`);
    console.log(`out-of-catalog correctly empty: ${pct(outEmpty, outTotal)}`);

    // Sweep uses vector matches only (keyword boost is threshold-independent).
    console.log('\nThreshold sweep (vector matches only):');
    console.log('min    hit@1  hit@3  out-empty');
    for (const t of SWEEP) {
      let h1 = 0,
        h3 = 0,
        empty = 0;
      for (const { c, raw } of rows) {
        const kept = raw.filter(
          (r) => r.matchType === 'vector' && r.similarity >= t,
        );
        if (c.expected.length === 0) {
          if (kept.length === 0) empty++;
        } else {
          if (kept[0] && c.expected.includes(kept[0].sku)) h1++;
          if (kept.slice(0, 3).some((r) => c.expected.includes(r.sku))) h3++;
        }
      }
      console.log(
        `${t.toFixed(2)}   ${String(h1).padStart(2)}/${inCatalog}  ${String(h3).padStart(2)}/${inCatalog}  ${empty}/${outTotal}`,
      );
    }
    const outTops = rows
      .filter(({ c, raw }) => c.expected.length === 0 && raw[0])
      .map(({ c, raw }) => `${raw[0].similarity.toFixed(3)} "${c.query}"`);
    if (outTops.length)
      console.log(
        `\nBest similarity seen for out-of-catalog queries:\n  ${outTops.join('\n  ')}`,
      );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
