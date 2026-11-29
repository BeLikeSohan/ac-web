import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { AppModule } from '../src/app.module';
import { RetrievalService } from '../src/core/retrieval.service';
import { createTestDb, truncateAll } from './helpers/db';
import { FAKE_DIMS } from './helpers/fake-openai.service';

/** Unit vector at `angle` radians from the first axis, so cosine similarity to axis 0 is cos(angle). */
function vec(angle: number): number[] {
  const v = new Array<number>(FAKE_DIMS).fill(0);
  v[0] = Math.cos(angle);
  v[1] = Math.sin(angle);
  return v;
}
const QUERY_VECTOR = vec(0);

/** Part 7: vector search, with embeddings mocked so similarities are exact. */
describe('RetrievalService (e2e)', () => {
  const testDb = createTestDb();
  const embedTexts = jest.fn();
  let app: INestApplication;
  let retrieval: RetrievalService;
  let token: string;
  let storeId: string;
  let otherStoreId: string;

  const http = () => request(app.getHttpServer());
  const auth = (t = token) => ({ Authorization: `Bearer ${t}` });

  async function addProduct(
    store: string,
    p: {
      sku: string;
      name: string;
      angle?: number | null; // null = no embedding
      stock?: number;
      active?: boolean;
    },
  ) {
    await testDb.pool.query(
      `INSERT INTO products (store_id, name, price, sku, stock_quantity, is_active, embedding)
       VALUES ($1, $2, 100, $3, $4, $5, $6::vector)`,
      [
        store,
        p.name,
        p.sku,
        p.stock ?? 5,
        p.active ?? true,
        p.angle == null ? null : `[${vec(p.angle).join(',')}]`,
      ],
    );
  }

  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'M', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;
  const mkStore = async (name: string) =>
    (await http().post('/api/stores').set(auth()).send({ name }).expect(201))
      .body.id as string;

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue({ embedTexts })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    retrieval = app.get(RetrievalService);

    token = await signup('search@example.com');
    storeId = await mkStore('Search Store');
    otherStoreId = await mkStore('Other Store');

    // similarity to the query = cos(angle)
    await addProduct(storeId, {
      sku: 'NEAR-1',
      name: 'Alpha Shirt',
      angle: 0.2,
    }); // 0.98
    await addProduct(storeId, {
      sku: 'MID-2',
      name: 'Beta Jacket',
      angle: 0.8, // 0.70
      stock: 0,
    });
    await addProduct(storeId, {
      sku: 'FAR-3',
      name: 'Gamma Trousers',
      angle: 1.2, // 0.36
    });
    await addProduct(storeId, {
      sku: 'GONE-4',
      name: 'Delta Scarf',
      angle: 0.1,
      active: false,
    });
    await addProduct(storeId, {
      sku: 'NOVEC-5',
      name: 'Epsilon Socks',
      angle: null,
    });
    // Not embedded, so only keyword matching can find it.
    await addProduct(storeId, {
      sku: 'POLO-6',
      name: 'Polo T-Shirt - Navy',
      angle: null,
    });
    await addProduct(storeId, {
      sku: 'POLO-7',
      name: 'Polo T-Shirt - White',
      angle: null,
    });
    // Closer to the query than anything in storeId (similarity 1.0).
    await addProduct(otherStoreId, {
      sku: 'OTHER-1',
      name: 'Alpha Shirt',
      angle: 0,
    });
  });

  beforeEach(() => {
    embedTexts.mockReset();
    embedTexts.mockResolvedValue([QUERY_VECTOR]);
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('embeds the query and orders results by similarity', async () => {
    const results = await retrieval.searchProducts(storeId, 'something', {
      minSimilarity: 0,
    });
    expect(embedTexts).toHaveBeenCalledWith(['something']);
    expect(results.map((r) => r.sku)).toEqual(['NEAR-1', 'MID-2', 'FAR-3']);
    expect(results[0].similarity).toBeCloseTo(Math.cos(0.2), 4);
    expect(results[1].similarity).toBeCloseTo(Math.cos(0.8), 4);
    expect(results.every((r) => r.matchType === 'vector')).toBe(true);
    // Inactive and un-embedded products never appear via vector search.
    expect(results.map((r) => r.sku)).not.toContain('GONE-4');
    expect(results.map((r) => r.sku)).not.toContain('NOVEC-5');
    expect(JSON.stringify(results)).not.toMatch(/embedding/i);
    expect(typeof results[0].price).toBe('number');
  });

  it('drops rows below minSimilarity (default 0.55 from env)', async () => {
    const byDefault = await retrieval.searchProducts(storeId, 'something');
    expect(byDefault.map((r) => r.sku)).toEqual(['NEAR-1', 'MID-2']);

    const strict = await retrieval.searchProducts(storeId, 'something', {
      minSimilarity: 0.9,
    });
    expect(strict.map((r) => r.sku)).toEqual(['NEAR-1']);
  });

  it('honours k', async () => {
    const results = await retrieval.searchProducts(storeId, 'something', {
      k: 1,
      minSimilarity: 0,
    });
    expect(results.map((r) => r.sku)).toEqual(['NEAR-1']);
  });

  it('inStockOnly excludes out-of-stock products before applying k', async () => {
    const results = await retrieval.searchProducts(storeId, 'something', {
      inStockOnly: true,
      minSimilarity: 0,
    });
    expect(results.map((r) => r.sku)).toEqual(['NEAR-1', 'FAR-3']);

    // MID-2 is out of stock: with k=2 the next in-stock product fills the slot.
    const k2 = await retrieval.searchProducts(storeId, 'something', {
      inStockOnly: true,
      minSimilarity: 0,
      k: 2,
    });
    expect(k2.map((r) => r.sku)).toEqual(['NEAR-1', 'FAR-3']);
  });

  it('includes a product whose exact SKU is in the query, even below the threshold', async () => {
    const results = await retrieval.searchProducts(
      storeId,
      'is far-3 available?',
    );
    const far = results.find((r) => r.sku === 'FAR-3');
    expect(far).toMatchObject({ matchType: 'keyword' });
    expect(far?.similarity).toBeCloseTo(Math.cos(1.2), 4);
    // An exact SKU is the strongest signal: it comes first.
    expect(results[0].sku).toBe('FAR-3');
    expect(results.map((r) => r.sku)).toContain('NEAR-1');
  });

  it('includes a product whose name matches a word sequence of the query', async () => {
    const results = await retrieval.searchProducts(
      storeId,
      'do you have gamma trousers in blue',
    );
    expect(results.find((r) => r.sku === 'FAR-3')).toMatchObject({
      matchType: 'keyword',
    });
  });

  it('keyword matches can find un-embedded products but never inactive ones', async () => {
    const r = await retrieval.searchProducts(
      storeId,
      'epsilon socks and delta scarf please',
    );
    const skus = r.map((x) => x.sku);
    expect(skus).toContain('NOVEC-5');
    expect(r.find((x) => x.sku === 'NOVEC-5')?.similarity).toBe(0);
    expect(skus).not.toContain('GONE-4');
  });

  it('matches product words in a sentence, ignoring plurals, hyphens and filler words', async () => {
    for (const q of [
      'I am looking for polo shirts',
      'do you have any polo tshirts?',
      'polo t-shirt ache?',
    ]) {
      const r = await retrieval.searchProducts(storeId, q, {
        minSimilarity: 0.99,
      });
      expect(r.map((x) => x.sku).sort()).toEqual(['POLO-6', 'POLO-7']);
      expect(r.every((x) => x.matchType === 'keyword')).toBe(true);
    }
  });

  it('a single product word lists every product it names', async () => {
    const r = await retrieval.searchProducts(storeId, 'shirts', {
      minSimilarity: 0.99,
    });
    expect(r.map((x) => x.sku).sort()).toEqual(['NEAR-1', 'POLO-6', 'POLO-7']);
  });

  it('keeps only the best-matching products when one matches more query words', async () => {
    const r = await retrieval.searchProducts(storeId, 'navy polo shirt', {
      minSimilarity: 0.99,
    });
    expect(r.map((x) => x.sku)).toEqual(['POLO-6']);
  });

  it('does not keyword-match on filler words alone', async () => {
    const r = await retrieval.searchProducts(storeId, 'do you have anything?', {
      minSimilarity: 0.99,
    });
    expect(r).toEqual([]);
  });

  it('inStockOnly also applies to keyword matches', async () => {
    const r = await retrieval.searchProducts(storeId, 'beta jacket', {
      minSimilarity: 0.99,
      inStockOnly: true,
    });
    expect(r).toEqual([]);
  });

  it("never returns another store's products, even if their vectors are closer", async () => {
    const results = await retrieval.searchProducts(storeId, 'something', {
      minSimilarity: 0,
      k: 50,
    });
    expect(results.map((r) => r.sku)).not.toContain('OTHER-1');
    expect(results.every((r) => r.storeId === storeId)).toBe(true);

    // Same for keyword matching: the other store's SKU and an identical product name.
    const kw = await retrieval.searchProducts(storeId, 'other-1 alpha shirt', {
      minSimilarity: 0,
    });
    expect(kw.every((r) => r.storeId === storeId)).toBe(true);
    expect(kw.map((r) => r.sku)).not.toContain('OTHER-1');

    const fromOther = await retrieval.searchProducts(otherStoreId, 'x', {
      minSimilarity: 0,
    });
    expect(fromOther.map((r) => r.sku)).toEqual(['OTHER-1']);
  });

  it('returns nothing for a blank query without calling OpenAI', async () => {
    expect(await retrieval.searchProducts(storeId, '   ')).toEqual([]);
    expect(embedTexts).not.toHaveBeenCalled();
  });

  describe('GET /api/stores/:storeId/search', () => {
    const url = (id = storeId) => `/api/stores/${id}/search`;

    it('returns results with similarity and match_type', async () => {
      const res = await http()
        .get(url())
        .query({ q: 'is far-3 available?', k: 3 })
        .set(auth())
        .expect(200);
      expect(res.body.query).toBe('is far-3 available?');
      expect(res.body.results[0]).toMatchObject({
        sku: 'FAR-3',
        match_type: 'keyword',
        stock_quantity: 5,
      });
      expect(res.body.results[1]).toMatchObject({
        sku: 'NEAR-1',
        match_type: 'vector',
      });
      expect(res.body.results[1].similarity).toBeCloseTo(Math.cos(0.2), 3);
      expect(JSON.stringify(res.body)).not.toMatch(/embedding/i);
    });

    it('requires authentication', async () => {
      await http().get(url()).query({ q: 'x' }).expect(401);
    });

    it("404s for another merchant's store", async () => {
      const other = await signup('intruder@example.com');
      await http().get(url()).query({ q: 'x' }).set(auth(other)).expect(404);
    });

    it('validates q and k', async () => {
      await http().get(url()).set(auth()).expect(400);
      await http().get(url()).query({ q: 'x', k: 0 }).set(auth()).expect(400);
      await http().get(url()).query({ q: 'x', k: 999 }).set(auth()).expect(400);
    });
  });
});
