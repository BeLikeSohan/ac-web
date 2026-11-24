import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ProductEmbeddingService } from '../modules/products/product-embedding.service';

/** npm run embeddings:backfill — embeds every product (all stores) with a missing or stale embedding. */
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  try {
    const results = await app.get(ProductEmbeddingService).reindexAllStores();
    for (const r of results) {
      console.log(
        `${r.slug}: ${r.reindexed} embedded, ${r.skipped} up to date, ${r.failed} failed (of ${r.total})`,
      );
    }
    const failed = results.reduce((n, r) => n + r.failed, 0);
    if (failed > 0) process.exitCode = 1;
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
