import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  or,
  SQL,
  sql,
} from 'drizzle-orm';
import { GeminiService } from '../ai/gemini.service';
import { AppConfigService } from '../config/app-config.service';
import { Database, DRIZZLE } from '../db/db.module';
import { products } from '../db/schema';

export interface SearchOptions {
  /** Max vector matches (keyword extras may come on top). Default 5. */
  k?: number;
  /** Cosine similarity floor for vector matches. Default: env SEARCH_MIN_SIMILARITY. */
  minSimilarity?: number;
  /** Only products with stock > 0. Default false. */
  inStockOnly?: boolean;
}

/** A product row as retrieved. Deliberately has no embedding fields. */
export interface SearchResult {
  id: string;
  storeId: string;
  name: string;
  description: string | null;
  category: string | null;
  price: number;
  sku: string;
  stockQuantity: number;
  attributes: Record<string, unknown> | null;
  imageUrl: string | null;
  isActive: boolean;
  /** Cosine similarity to the query, 0..1 (0 if the product has no embedding yet). */
  similarity: number;
  /** 'keyword' = included only because of the SKU / product-name boost. */
  matchType: 'vector' | 'keyword';
}

const DEFAULT_K = 5;
const MAX_K = 50;
/** Embedding long input wastes time; a product question is never this long. */
const MAX_QUERY_CHARS = 500;
/** Keyword boost is a safety net, so it is kept small. */
const KEYWORD_LIMIT = 5;
const MAX_NAME_SEQUENCES = 40;
const MIN_SEQUENCE_CHARS = 5;

// \p{M} keeps Bangla vowel signs attached to their letters.
const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:[-'][\p{L}\p{M}\p{N}]+)*/gu;

const escapeLike = (s: string) => s.replace(/[\%_]/g, '\$&');

/** Embeddings are never selected, so they can't leak out of this service. */
const columns = {
  id: products.id,
  storeId: products.storeId,
  name: products.name,
  description: products.description,
  category: products.category,
  price: products.price,
  sku: products.sku,
  stockQuantity: products.stockQuantity,
  attributes: products.attributes,
  imageUrl: products.imageUrl,
  isActive: products.isActive,
};

/**
 * Contiguous 2..5-word sequences of the query, e.g. "cotton panjabi for eid" ->
 * "cotton panjabi", "panjabi for", ..., used to ILIKE-match product names. Single words
 * are too noisy ("cotton" would match half the catalog), so they are not used.
 */
export function wordSequences(query: string): string[] {
  const words = query.toLowerCase().match(WORD_RE) ?? [];
  const out = new Set<string>();
  for (let n = Math.min(5, words.length); n >= 2; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const seq = words.slice(i, i + n).join(' ');
      if (seq.length >= MIN_SEQUENCE_CHARS) out.add(seq);
    }
  }
  return [...out].slice(0, MAX_NAME_SEQUENCES);
}

type Hit = Omit<SearchResult, 'price' | 'similarity' | 'matchType'> & {
  price: string;
  similarity: number | string | null;
};

@Injectable()
export class RetrievalService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly gemini: GeminiService,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Semantic search over one store's active, embedded products, plus a small keyword
   * boost for exact SKUs and product names. Always scoped by `storeId`.
   */
  async searchProducts(
    storeId: string,
    queryText: string,
    options: SearchOptions = {},
  ): Promise<SearchResult[]> {
    const query = queryText.trim().slice(0, MAX_QUERY_CHARS);
    if (!query) return [];
    const k = Math.min(Math.max(Math.trunc(options.k ?? DEFAULT_K), 1), MAX_K);
    const minSimilarity =
      options.minSimilarity ?? this.config.searchMinSimilarity;
    const inStockOnly = options.inStockOnly ?? false;

    const [queryVector] = await this.gemini.embedTexts(
      [query],
      'RETRIEVAL_QUERY',
    );
    // pgvector text format, sent as one bound parameter and cast in SQL.
    const q = sql`${`[${queryVector.join(',')}]`}::vector`;
    const similarity = sql<number>`1 - (${products.embedding} <=> ${q})`;
    const base = [
      eq(products.storeId, storeId),
      eq(products.isActive, true),
      inStockOnly ? gt(products.stockQuantity, 0) : undefined,
    ];

    // The one vector query: nearest neighbours by cosine distance.
    const vectorRows: Hit[] = await this.db
      .select({ ...columns, similarity })
      .from(products)
      .where(and(...base, isNotNull(products.embedding)))
      .orderBy(sql`${products.embedding} <=> ${q}`)
      .limit(k);

    const results = new Map<string, SearchResult>();
    for (const row of vectorRows) {
      const s = Number(row.similarity);
      if (s >= minSimilarity) results.set(row.id, toResult(row, s, 'vector'));
    }

    // Keyword boost: rescues exact SKU / name mentions that fall below the threshold.
    const keywordRows = await this.keywordMatches(query, q, base);
    const skuHits = new Set<string>();
    for (const row of keywordRows) {
      if (row.skuHit) skuHits.add(row.id);
      if (!results.has(row.id)) {
        results.set(
          row.id,
          toResult(row, Number(row.similarity ?? 0), 'keyword'),
        );
      }
    }

    // An exact SKU in the query is the strongest signal, so it goes first.
    return [...results.values()].sort(
      (a, b) =>
        Number(skuHits.has(b.id)) - Number(skuHits.has(a.id)) ||
        b.similarity - a.similarity,
    );
  }

  /**
   * Active products of one store by id, in the order of `ids` (used to carry context
   * across turns). similarity is 0 because nothing was searched.
   */
  async getProductsByIds(
    storeId: string,
    ids: string[],
  ): Promise<SearchResult[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select(columns)
      .from(products)
      .where(
        and(
          eq(products.storeId, storeId),
          eq(products.isActive, true),
          inArray(products.id, ids),
        ),
      );
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toResult({ ...row, similarity: 0 }, 0, 'vector')] : [];
    });
  }

  private async keywordMatches(
    query: string,
    queryVector: SQL,
    base: (SQL | undefined)[],
  ): Promise<(Hit & { skuHit: boolean })[]> {
    const lowered = query.toLowerCase();
    const skuHit = sql<boolean>`position(lower(${products.sku}) in ${lowered}::text) > 0`;
    const nameInQuery = sql`position(lower(${products.name}) in ${lowered}::text) > 0`;
    const nameMatches = wordSequences(query).map((seq) =>
      ilike(products.name, `%${escapeLike(seq)}%`),
    );

    // Products without an embedding can still be found by keyword.
    const similarity = sql<number>`coalesce(1 - (${products.embedding} <=> ${queryVector}), 0)`;

    return this.db
      .select({ ...columns, similarity, skuHit })
      .from(products)
      .where(and(...base, or(skuHit, nameInQuery, ...nameMatches)))
      .orderBy(desc(skuHit), desc(similarity))
      .limit(KEYWORD_LIMIT);
  }
}

function toResult(
  row: Hit,
  similarity: number,
  matchType: SearchResult['matchType'],
): SearchResult {
  return {
    id: row.id,
    storeId: row.storeId,
    name: row.name,
    description: row.description,
    category: row.category,
    price: Number(row.price),
    sku: row.sku,
    stockQuantity: row.stockQuantity,
    attributes: row.attributes,
    imageUrl: row.imageUrl,
    isActive: row.isActive,
    similarity,
    matchType,
  };
}
