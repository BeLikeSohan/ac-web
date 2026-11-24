import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { EMBED_BATCH_SIZE, GeminiService } from '../../ai/gemini.service';
import { Database, DRIZZLE } from '../../db/db.module';
import { products, stores } from '../../db/schema';
import { buildEmbeddingText, EmbeddableProduct } from './embedding.util';

export interface ReindexResult {
  /** Products in the store. */
  total: number;
  /** Embedded and saved just now. */
  reindexed: number;
  /** Already up to date. */
  skipped: number;
  /** Gemini failed; these stay pending. */
  failed: number;
}

/** Keeps products.embedding in sync with the product's text. */
@Injectable()
export class ProductEmbeddingService {
  private readonly logger = new Logger(ProductEmbeddingService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly gemini: GeminiService,
  ) {}

  /**
   * Embeds one product and saves it. Never throws: on a Gemini failure the product
   * keeps no (or no stale) embedding and the caller reports `pending`.
   */
  async embedProduct(
    storeId: string,
    product: EmbeddableProduct & { id: string },
  ): Promise<boolean> {
    const text = buildEmbeddingText(product);
    try {
      const [vector] = await this.gemini.embedTexts(
        [text],
        'RETRIEVAL_DOCUMENT',
      );
      await this.save(storeId, product.id, text, vector);
      return true;
    } catch (err) {
      this.logger.warn(
        `Embedding failed for product ${product.id}; left pending: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      // The old vector no longer matches the new text, so don't keep serving it.
      await this.db
        .update(products)
        .set({
          embedding: null,
          embeddingText: null,
          embeddingUpdatedAt: null,
          updatedAt: sql`${products.updatedAt}`,
        })
        .where(and(eq(products.id, product.id), eq(products.storeId, storeId)));
      return false;
    }
  }

  /** (Re)embeds every product of the store whose embedding is missing or out of date. */
  async reindexStore(storeId: string): Promise<ReindexResult> {
    const rows = await this.db
      .select({
        id: products.id,
        name: products.name,
        description: products.description,
        category: products.category,
        attributes: products.attributes,
        embeddingText: products.embeddingText,
        hasEmbedding: sql<boolean>`${products.embedding} is not null`,
      })
      .from(products)
      .where(eq(products.storeId, storeId))
      .orderBy(asc(products.id));

    const stale = rows
      .map((r) => ({ ...r, text: buildEmbeddingText(r) }))
      .filter((r) => !r.hasEmbedding || r.embeddingText !== r.text);

    const result: ReindexResult = {
      total: rows.length,
      reindexed: 0,
      skipped: rows.length - stale.length,
      failed: 0,
    };

    for (let i = 0; i < stale.length; i += EMBED_BATCH_SIZE) {
      const batch = stale.slice(i, i + EMBED_BATCH_SIZE);
      try {
        const vectors = await this.gemini.embedTexts(
          batch.map((b) => b.text),
          'RETRIEVAL_DOCUMENT',
        );
        for (const [j, row] of batch.entries()) {
          await this.save(storeId, row.id, row.text, vectors[j]);
        }
        result.reindexed += batch.length;
      } catch (err) {
        result.failed += batch.length;
        this.logger.warn(
          `Reindex batch of ${batch.length} failed for store ${storeId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    return result;
  }

  /** Used by the backfill script. */
  async reindexAllStores(): Promise<
    ({ storeId: string; slug: string } & ReindexResult)[]
  > {
    const all = await this.db
      .select({ id: stores.id, slug: stores.slug })
      .from(stores)
      .orderBy(asc(stores.createdAt));
    const out: ({ storeId: string; slug: string } & ReindexResult)[] = [];
    for (const s of all) {
      out.push({
        storeId: s.id,
        slug: s.slug,
        ...(await this.reindexStore(s.id)),
      });
    }
    return out;
  }

  private async save(
    storeId: string,
    productId: string,
    text: string,
    vector: number[],
  ): Promise<void> {
    await this.db
      .update(products)
      .set({
        embedding: vector,
        embeddingText: text,
        embeddingUpdatedAt: new Date(),
        // Re-embedding isn't a catalog edit: keep updated_at as is.
        updatedAt: sql`${products.updatedAt}`,
      })
      .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
  }
}
