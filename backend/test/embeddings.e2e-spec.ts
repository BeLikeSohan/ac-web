import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { GeminiService } from '../src/ai/gemini.service';
import { AppModule } from '../src/app.module';
import { buildEmbeddingText } from '../src/modules/products/embedding.util';
import { createTestDb, truncateAll } from './helpers/db';
import { FakeGeminiService } from './helpers/fake-gemini.service';

/** TC-02: product embeddings. */
describe('Product embeddings (e2e)', () => {
  const testDb = createTestDb();
  const gemini = new FakeGeminiService();
  let app: INestApplication;
  let token: string;
  let storeId: string;
  let otherStoreId: string;

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const base = () => `/api/stores/${storeId}/products`;
  const create = async (body: Record<string, unknown>) =>
    (await http().post(base()).set(auth()).send(body).expect(201)).body;
  const dbRow = async (id: string) =>
    (
      await testDb.pool.query(
        `SELECT vector_dims(embedding) AS dims, embedding IS NULL AS missing,
                embedding_text, embedding_updated_at, updated_at
           FROM products WHERE id = $1`,
        [id],
      )
    ).rows[0];

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GeminiService)
      .useValue(gemini)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    token = (
      await http()
        .post('/api/auth/signup')
        .send({
          name: 'M',
          email: 'emb@example.com',
          password: 'correct-horse',
        })
        .expect(201)
    ).body.token;
    const mk = async (name: string) =>
      (await http().post('/api/stores').set(auth()).send({ name }).expect(201))
        .body.id as string;
    storeId = await mk('Embed Store');
    otherStoreId = await mk('Other Store');
  });

  beforeEach(() => gemini.reset());

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('create stores a 768-dim embedding and its source text', async () => {
    const attributes = { colors: ['white'], tags: ['punjabi', 'পাঞ্জাবি'] };
    const body = await create({
      name: 'Cotton Panjabi',
      price: 1500,
      sku: 'E-1',
      category: 'panjabi',
      attributes,
    });
    expect(body.embedding_status).toBe('ready');
    expect(JSON.stringify(body)).not.toMatch(/"embedding"|embedding_text/);

    const row = await dbRow(body.id);
    expect(row.dims).toBe(768);
    expect(row.embedding_text).toBe(
      buildEmbeddingText({
        name: 'Cotton Panjabi',
        category: 'panjabi',
        attributes,
      }),
    );
    expect(row.embedding_text).toContain('পাঞ্জাবি');
    expect(row.embedding_updated_at).not.toBeNull();
    expect(gemini.embedCalls[0].taskType).toBe('RETRIEVAL_DOCUMENT');
  });

  it('updating the description re-embeds (new text + timestamp); price/stock do not', async () => {
    const { id } = await create({
      name: 'Linen Shirt',
      price: 900,
      sku: 'E-2',
    });
    const before = await dbRow(id);
    gemini.reset();

    await http()
      .patch(`${base()}/${id}`)
      .set(auth())
      .send({ price: 950 })
      .expect(200);
    await http()
      .patch(`${base()}/${id}/stock`)
      .set(auth())
      .send({ adjust: 5 })
      .expect(200);
    expect(gemini.embedCalls).toHaveLength(0);
    const unchanged = await dbRow(id);
    expect(unchanged.embedding_text).toBe(before.embedding_text);
    expect(unchanged.embedding_updated_at).toEqual(before.embedding_updated_at);

    await new Promise((r) => setTimeout(r, 20));
    const res = await http()
      .patch(`${base()}/${id}`)
      .set(auth())
      .send({ description: 'Breathable summer linen' })
      .expect(200);
    expect(res.body.embedding_status).toBe('ready');
    expect(gemini.embedCalls).toHaveLength(1);
    const after = await dbRow(id);
    expect(after.embedding_text).toContain('Breathable summer linen');
    expect(after.embedding_text).not.toBe(before.embedding_text);
    expect(after.embedding_updated_at.getTime()).toBeGreaterThan(
      before.embedding_updated_at.getTime(),
    );
  });

  it('Gemini failure on create still saves the product as pending', async () => {
    gemini.embedError = new Error('gemini down');
    const body = await create({ name: 'Offline Item', price: 100, sku: 'E-3' });
    expect(body.embedding_status).toBe('pending');
    expect((await dbRow(body.id)).missing).toBe(true);

    const got = await http()
      .get(`${base()}/${body.id}`)
      .set(auth())
      .expect(200);
    expect(got.body.embedding_status).toBe('pending');
  });

  it('Gemini failure on update clears the stale embedding and reports pending', async () => {
    const { id } = await create({ name: 'Will Fail', price: 100, sku: 'E-4' });
    gemini.embedError = new Error('gemini down');
    const res = await http()
      .patch(`${base()}/${id}`)
      .set(auth())
      .send({ name: 'Will Fail Renamed' })
      .expect(200);
    expect(res.body).toMatchObject({
      name: 'Will Fail Renamed',
      embedding_status: 'pending',
    });
    expect((await dbRow(id)).missing).toBe(true);
  });

  it('reindex fills missing and stale embeddings, only for this store', async () => {
    // Pending so far in this store: E-3 and E-4. Add one stale (text edited behind our back).
    const { id: staleId } = await create({
      name: 'Stale One',
      price: 1,
      sku: 'E-5',
    });
    await testDb.pool.query(
      "UPDATE products SET description = 'edited directly' WHERE id = $1",
      [staleId],
    );
    // Another store's pending product must be left alone.
    gemini.embedError = new Error('down');
    const other = (
      await http()
        .post(`/api/stores/${otherStoreId}/products`)
        .set(auth())
        .send({ name: 'Other Pending', price: 5, sku: 'O-1' })
        .expect(201)
    ).body;
    gemini.reset();

    const res = await http().post(`${base()}/reindex`).set(auth()).expect(200);
    const { rows } = await testDb.pool.query(
      'SELECT count(*)::int AS n FROM products WHERE store_id = $1',
      [storeId],
    );
    expect(res.body).toEqual({
      total: rows[0].n,
      reindexed: 3,
      skipped: rows[0].n - 3,
      failed: 0,
    });

    const { rows: missing } = await testDb.pool.query(
      'SELECT count(*)::int AS n FROM products WHERE store_id = $1 AND embedding IS NULL',
      [storeId],
    );
    expect(missing[0].n).toBe(0);
    expect((await dbRow(staleId)).embedding_text).toContain('edited directly');
    expect((await dbRow(other.id)).missing).toBe(true);

    // A second run has nothing to do.
    gemini.reset();
    const again = await http()
      .post(`${base()}/reindex`)
      .set(auth())
      .expect(200);
    expect(again.body).toMatchObject({ reindexed: 0, failed: 0 });
    expect(gemini.embedCalls).toHaveLength(0);
  });

  it('reindex reports failures instead of throwing', async () => {
    gemini.embedError = new Error('down');
    const body = await create({ name: 'Needs Reindex', price: 1, sku: 'E-6' });
    expect(body.embedding_status).toBe('pending');
    const res = await http().post(`${base()}/reindex`).set(auth()).expect(200);
    expect(res.body).toMatchObject({ reindexed: 0, failed: 1 });
  });

  it('reindex requires authentication', async () => {
    await http().post(`${base()}/reindex`).expect(401);
  });
});
