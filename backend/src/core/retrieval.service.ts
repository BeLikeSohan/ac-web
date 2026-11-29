import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  or,
  SQL,
  sql,
} from 'drizzle-orm';
import { OpenAiService } from '../ai/openai.service';
import { AppConfigService } from '../config/app-config.service';
import { Database, DRIZZLE } from '../db/db.module';
import { productImages, products } from '../db/schema';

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
const MAX_TOKENS = 8;
const MIN_TOKEN_CHARS = 3;

// \p{M} keeps Bangla vowel signs attached to their letters.
const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:[-'][\p{L}\p{M}\p{N}]+)*/gu;
/** Separators stripped from both tokens and names, so "t-shirt", "tshirt" and "T-Shirt" agree. */
const SEPARATORS_RE = /[\s\-_.,/'()&+]+/g;
const SEPARATORS_SQL = "[[:space:]_.,/'()&+-]+";

/** Filler words (English, Banglish, Bangla) that say nothing about which product is wanted. */
const STOPWORDS = new Set([
  // English
  'the',
  'and',
  'for',
  'are',
  'you',
  'your',
  'have',
  'has',
  'any',
  'anything',
  'some',
  'something',
  'looking',
  'look',
  'want',
  'wanna',
  'need',
  'show',
  'please',
  'pls',
  'plz',
  'can',
  'could',
  'would',
  'like',
  'get',
  'buy',
  'there',
  'what',
  'which',
  'how',
  'much',
  'many',
  'price',
  'prices',
  'cost',
  'available',
  'stock',
  'sell',
  'selling',
  'sale',
  'item',
  'items',
  'product',
  'products',
  'this',
  'that',
  'these',
  'those',
  'with',
  'from',
  'our',
  'hello',
  'hey',
  'does',
  'did',
  'got',
  'shop',
  'store',
  'also',
  'more',
  'other',
  'all',
  'size',
  'sizes',
  'color',
  'colour',
  'colors',
  'colours',
  'about',
  'tell',
  'list',
  'kind',
  'kinds',
  'type',
  'types',
  'one',
  'ones',
  'still',
  'now',
  'today',
  'thanks',
  'thank',
  // Banglish
  'ache',
  'ase',
  'achhe',
  'acche',
  'koto',
  'dam',
  'dite',
  'den',
  'chai',
  'amar',
  'apnar',
  'apnader',
  'kono',
  'eta',
  'ota',
  'kemon',
  'hobe',
  'nai',
  'nei',
  'ekta',
  'kichu',
  'ami',
  'apni',
  'tumi',
  'bhai',
  'vai',
  'apu',
  'dekhan',
  'dekhao',
  'kinte',
  'kinbo',
  'lagbe',
  'jonno',
  'diye',
  'kore',
  'korte',
  'hoy',
  'ki',
  // Bangla
  'আছে',
  'কি',
  'কত',
  'দাম',
  'আমি',
  'চাই',
  'একটা',
  'আপনার',
  'কোন',
  'কিছু',
  'লাগবে',
  'দেখান',
]);

/** Naive English singular: shirts -> shirt, dresses -> dress, panties -> panty. */
function singular(word: string): string {
  if (!/^[a-z]+$/.test(word) || word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/**
 * The product-describing words of a query, normalised for matching against names:
 * "I am looking for polo shirts" -> ["polo", "shirt"].
 */
export function searchTokens(query: string): string[] {
  const words = query.toLowerCase().match(WORD_RE) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    if (STOPWORDS.has(w)) continue;
    const token = singular(w.replace(SEPARATORS_RE, ''));
    if (token.length >= MIN_TOKEN_CHARS && !STOPWORDS.has(token))
      out.add(token);
  }
  return [...out].slice(0, MAX_TOKENS);
}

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

/** One category of a store's catalog, for "what do you sell?" questions. */
export interface CatalogCategory {
  /** null = products without a category. */
  category: string | null;
  total: number;
  inStock: number;
  /** A few product names, in-stock first. */
  examples: string[];
}

const OVERVIEW_CATEGORIES = 20;
const OVERVIEW_EXAMPLES = 3;

type Hit = Omit<SearchResult, 'price' | 'similarity' | 'matchType'> & {
  price: string;
  similarity: number | string | null;
};

@Injectable()
export class RetrievalService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly openai: OpenAiService,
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

    const [queryVector] = await this.openai.embedTexts([query]);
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

  /** The store's active catalog grouped by category, biggest first. Always scoped by storeId. */
  async catalogOverview(storeId: string): Promise<CatalogCategory[]> {
    const rows = await this.db
      .select({
        category: products.category,
        total: sql<number>`count(*)::int`,
        inStock: sql<number>`(count(*) filter (where ${products.stockQuantity} > 0))::int`,
        examples: sql<
          string[]
        >`(array_agg(${products.name} order by (${products.stockQuantity} > 0) desc, ${products.name}))[1:${sql.raw(String(OVERVIEW_EXAMPLES))}]`,
      })
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.isActive, true)))
      .groupBy(products.category)
      .orderBy(desc(sql`count(*)`), products.category)
      .limit(OVERVIEW_CATEGORIES);
    return rows.map((r) => ({ ...r, examples: r.examples ?? [] }));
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

  /** Object key of each product's primary uploaded image (lowest position), scoped by store. */
  async getPrimaryImageKeys(
    storeId: string,
    productIds: string[],
  ): Promise<Map<string, string>> {
    if (productIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([productImages.productId], {
        productId: productImages.productId,
        objectKey: productImages.objectKey,
      })
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          inArray(productImages.productId, productIds),
        ),
      )
      .orderBy(
        productImages.productId,
        productImages.position,
        productImages.createdAt,
      );
    return new Map(rows.map((r) => [r.productId, r.objectKey]));
  }

  /**
   * Keyword boost: exact SKU, the full product name inside the query, or query words found
   * in the product's name/category ("polo shirts" -> "Polo T-Shirt - Navy"). Only the
   * best-matching tier of word matches is kept, so one shared word ("blue") doesn't pull
   * in unrelated products when another product matches more of the query.
   */
  private async keywordMatches(
    query: string,
    queryVector: SQL,
    base: (SQL | undefined)[],
  ): Promise<(Hit & { skuHit: boolean })[]> {
    const lowered = query.toLowerCase();
    const skuHit = sql<boolean>`position(lower(${products.sku}) in ${lowered}::text) > 0`;
    const nameInQuery = sql<boolean>`position(lower(${products.name}) in ${lowered}::text) > 0`;
    const haystack = sql`regexp_replace(lower(${products.name} || ' ' || coalesce(${products.category}, '')), ${SEPARATORS_SQL}::text, '', 'g')`;
    const tokenHits = searchTokens(query).map(
      (t) => sql`(position(${t}::text in ${haystack}) > 0)::int`,
    );
    const tokenScore = tokenHits.length
      ? sql<number>`(${sql.join(tokenHits, sql` + `)})`
      : sql<number>`0::int`;

    // Products without an embedding can still be found by keyword.
    const similarity = sql<number>`coalesce(1 - (${products.embedding} <=> ${queryVector}), 0)`;

    const rows = await this.db
      .select({
        ...columns,
        similarity,
        skuHit,
        nameHit: nameInQuery,
        score: tokenScore,
      })
      .from(products)
      .where(and(...base, or(skuHit, nameInQuery, sql`${tokenScore} > 0`)))
      .orderBy(
        desc(skuHit),
        desc(nameInQuery),
        desc(tokenScore),
        desc(similarity),
      )
      .limit(KEYWORD_LIMIT);

    const best = Math.max(0, ...rows.map((r) => Number(r.score)));
    return rows
      .filter((r) => r.skuHit || r.nameHit || Number(r.score) === best)
      .map((r) => ({ ...r, skuHit: Boolean(r.skuHit) }));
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
