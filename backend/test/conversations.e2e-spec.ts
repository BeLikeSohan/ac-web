import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { AppModule } from '../src/app.module';
import { createTestDb, truncateAll } from './helpers/db';
import {
  FakeOpenAiService,
  fakeEmbedding,
  turn,
} from './helpers/fake-openai.service';

/** Part 14: merchant conversation list + transcript API. */
describe('Conversations (e2e)', () => {
  const testDb = createTestDb();
  const openai = new FakeOpenAiService();
  let app: INestApplication;
  let tokenA: string;
  let tokenB: string;
  let storeA: string;
  let productId: string;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const query = async <T = any>(sql: string, params: unknown[] = []) =>
    (await testDb.pool.query(sql, params)).rows as T[];
  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'M', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;
  const chat = (session: string, text: string, channel = 'playground') =>
    http()
      .post(`/api/stores/${storeA}/playground/chat`)
      .set(auth(tokenA))
      .send({ sessionId: session, text, channel })
      .expect(200);

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue(openai)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();

    tokenA = await signup('conv-a@example.com');
    tokenB = await signup('conv-b@example.com');
    storeA = (
      await http()
        .post('/api/stores')
        .set(auth(tokenA))
        .send({ name: 'A Store' })
        .expect(201)
    ).body.id;
    const [p] = await query<{ id: string }>(
      `INSERT INTO products (store_id, name, price, sku, stock_quantity, embedding)
       VALUES ($1, 'Blue Panjabi', 1200, 'PJ-1', 5, $2::vector) RETURNING id`,
      [storeA, `[${fakeEmbedding('blue panjabi').join(',')}]`],
    );
    productId = p.id;
  });

  beforeEach(() => openai.reset());

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('lists conversations newest activity first with preview and count', async () => {
    openai.jsonQueue = [turn('We have Blue Panjabi.', 'browse')];
    await chat('older', 'blue panjabi?');
    openai.jsonQueue = [turn('Yes, in stock.', 'browse')];
    await chat('newer', 'blue panjabi dam koto?');

    const res = await http()
      .get(`/api/stores/${storeA}/conversations`)
      .set(auth(tokenA))
      .expect(200);
    expect(res.body.total).toBe(2);
    expect(res.body.items.map((c: any) => c.customer.channel_user_id)).toEqual([
      'newer',
      'older',
    ]);
    expect(res.body.items[0]).toMatchObject({
      channel: 'playground',
      state: 'browsing',
      last_message: 'Yes, in stock.',
      message_count: 2,
    });
    expect(res.body.items[0].last_message_at).toBeTruthy();
  });

  it('filters by channel and paginates', async () => {
    const [c] = await query(
      `INSERT INTO customers (store_id, channel, channel_user_id, display_name)
       VALUES ($1, 'telegram', 'tg-1', 'Karim') RETURNING id`,
      [storeA],
    );
    await query(
      `INSERT INTO conversations (store_id, customer_id, channel) VALUES ($1, $2, 'telegram')`,
      [storeA, c.id],
    );
    const tg = await http()
      .get(`/api/stores/${storeA}/conversations?channel=telegram`)
      .set(auth(tokenA))
      .expect(200);
    expect(tg.body.total).toBe(1);
    expect(tg.body.items[0].customer.display_name).toBe('Karim');
    expect(tg.body.items[0].message_count).toBe(0);
    expect(tg.body.items[0].last_message).toBeNull();

    const page = await http()
      .get(`/api/stores/${storeA}/conversations?pageSize=1&page=2`)
      .set(auth(tokenA))
      .expect(200);
    expect(page.body).toMatchObject({ total: 3, page: 2, pageSize: 1 });
    expect(page.body.items).toHaveLength(1);
    await http()
      .get(`/api/stores/${storeA}/conversations?channel=bogus`)
      .set(auth(tokenA))
      .expect(400);
  });

  it('returns messages with retrieved products, timings and intent', async () => {
    const list = await http()
      .get(`/api/stores/${storeA}/conversations?channel=playground`)
      .set(auth(tokenA));
    const conv = list.body.items.find(
      (c: any) => c.customer.channel_user_id === 'older',
    );
    const res = await http()
      .get(`/api/stores/${storeA}/conversations/${conv.id}/messages`)
      .set(auth(tokenA))
      .expect(200);
    expect(res.body.items.map((m: any) => m.role)).toEqual([
      'customer',
      'assistant',
    ]);
    expect(res.body.items[0].content).toBe('blue panjabi?');
    const meta = res.body.items[1].metadata;
    expect(meta.intent).toBe('browse');
    expect(meta.timings).toHaveProperty('totalMs');
    expect(meta.retrieved[0]).toMatchObject({
      id: productId,
      name: 'Blue Panjabi',
    });
    expect(typeof meta.retrieved[0].similarity).toBe('number');
  });

  it('requires auth', async () => {
    await http().get(`/api/stores/${storeA}/conversations`).expect(401);
  });

  it("merchant B cannot list or read A's conversations", async () => {
    await http()
      .get(`/api/stores/${storeA}/conversations`)
      .set(auth(tokenB))
      .expect(404);
    const [conv] = await query<{ id: string }>(
      'SELECT id FROM conversations WHERE store_id = $1 LIMIT 1',
      [storeA],
    );
    await http()
      .get(`/api/stores/${storeA}/conversations/${conv.id}/messages`)
      .set(auth(tokenB))
      .expect(404);

    // B's own store sees nothing of A's, and A's conversation id is unknown there.
    const storeB = (
      await http()
        .post('/api/stores')
        .set(auth(tokenB))
        .send({ name: 'B Store' })
        .expect(201)
    ).body.id;
    const own = await http()
      .get(`/api/stores/${storeB}/conversations`)
      .set(auth(tokenB))
      .expect(200);
    expect(own.body).toMatchObject({ total: 0, items: [] });
    await http()
      .get(`/api/stores/${storeB}/conversations/${conv.id}/messages`)
      .set(auth(tokenB))
      .expect(404);
  });

  it('has an index on messages(store_id, created_at)', async () => {
    const rows = await query(
      `SELECT 1 FROM pg_indexes WHERE indexname = 'messages_store_created_idx'`,
    );
    expect(rows).toHaveLength(1);
  });
});
