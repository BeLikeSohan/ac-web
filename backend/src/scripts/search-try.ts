import { RetrievalService } from '../core/retrieval.service';
import { bootstrap, numberFlag, parseArgs } from './search-common';

/**
 * npm run search:try -- "query text" [--k=5] [--min=0.55] [--store=slug] [--in-stock]
 * Prints the top results with similarity. Uses the real Gemini API.
 */
async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const query = positional.join(' ').trim();
  if (!query) {
    throw new Error(
      'Usage: npm run search:try -- "query text" [--k=5] [--min=0.55]',
    );
  }
  const { app, storeId } = await bootstrap(flags.store);
  try {
    const started = Date.now();
    const results = await app
      .get(RetrievalService)
      .searchProducts(storeId, query, {
        k: numberFlag(flags, 'k'),
        minSimilarity: numberFlag(flags, 'min'),
        inStockOnly: 'in-stock' in flags,
      });
    console.log(
      `"${query}" -> ${results.length} result(s) in ${Date.now() - started} ms`,
    );
    for (const r of results) {
      console.log(
        `  ${r.similarity.toFixed(3)}  ${r.matchType.padEnd(7)}  ${r.sku.padEnd(8)}  ${r.name}  (stock ${r.stockQuantity})`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
