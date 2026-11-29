import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { createTestDb, truncateAll } from './helpers/db';

describe('Stores + tenant isolation (e2e) - TC-12', () => {
  const testDb = createTestDb();
  let app: INestApplication;
  let tokenA: string;
  let tokenB: string;
  let storeId: string;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'Merchant', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    tokenA = await signup('a@example.com');
    tokenB = await signup('b@example.com');
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('A creates a store: slug from name, defaults, no secrets', async () => {
    const res = await http()
      .post('/api/stores')
      .set(auth(tokenA))
      .send({ name: 'Rina Fashion House' })
      .expect(201);
    expect(res.body).toMatchObject({
      name: 'Rina Fashion House',
      slug: 'rina-fashion-house',
      currency: 'BDT',
      bot_tone: 'friendly',
      bot_persona: null,
      telegram_connected: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/token_|secret/i);
    storeId = res.body.id;
  });

  it('same name again gets a suffixed unique slug', async () => {
    const res = await http()
      .post('/api/stores')
      .set(auth(tokenB))
      .send({
        name: 'Rina Fashion House',
        currency: 'usd',
        bot_tone: 'casual',
        bot_persona: 'Friendly',
      })
      .expect(201);
    expect(res.body.slug).toMatch(/^rina-fashion-house-[0-9a-f]{6}$/);
    expect(res.body.currency).toBe('USD');
    expect(res.body.bot_persona).toBe('Friendly');
    expect(res.body.bot_tone).toBe('casual');
  });

  it('invalid create body -> 400', async () => {
    await http()
      .post('/api/stores')
      .set(auth(tokenA))
      .send({ name: '', currency: 'taka' })
      .expect(400);
  });

  it("GET /api/stores lists only the caller's stores", async () => {
    const a = await http().get('/api/stores').set(auth(tokenA)).expect(200);
    expect(a.body.map((s: { id: string }) => s.id)).toEqual([storeId]);
    const b = await http().get('/api/stores').set(auth(tokenB)).expect(200);
    expect(b.body).toHaveLength(1);
    expect(b.body[0].id).not.toBe(storeId);
  });

  it('never exposes secrets; telegram_connected reflects the token', async () => {
    await testDb.pool.query(
      "UPDATE stores SET telegram_bot_token = 'tok-123', telegram_bot_username = 'rina_bot' WHERE id = $1",
      [storeId],
    );
    const res = await http()
      .get(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(res.body.telegram_connected).toBe(true);
    expect(res.body.telegram_bot_username).toBe('rina_bot');
    expect(JSON.stringify(res.body)).not.toMatch(/tok-123/);
    expect(Object.keys(res.body)).not.toEqual(
      expect.arrayContaining(['telegram_bot_token']),
    );
  });

  it('owner can PATCH; empty patch -> 400', async () => {
    const res = await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({ name: 'Rina Boutique', bot_persona: 'Polite' })
      .expect(200);
    expect(res.body).toMatchObject({
      name: 'Rina Boutique',
      bot_persona: 'Polite',
      slug: 'rina-fashion-house',
    });
    await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({})
      .expect(400);
  });

  it('PATCH bot personality: tone + persona, empty persona clears it, bad values -> 400', async () => {
    const res = await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({ bot_tone: 'formal', bot_persona: 'Your name is Mitu.' })
      .expect(200);
    expect(res.body).toMatchObject({
      bot_tone: 'formal',
      bot_persona: 'Your name is Mitu.',
    });
    const cleared = await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({ bot_persona: '   ' })
      .expect(200);
    expect(cleared.body).toMatchObject({
      bot_tone: 'formal',
      bot_persona: null,
    });
    await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({ bot_tone: 'rude' })
      .expect(400);
    await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .send({ bot_persona: 'x'.repeat(1001) })
      .expect(400);
  });

  it("B gets 404 on GET/PATCH/DELETE of A's store, and nothing changes", async () => {
    await http().get(`/api/stores/${storeId}`).set(auth(tokenB)).expect(404);
    await http()
      .patch(`/api/stores/${storeId}`)
      .set(auth(tokenB))
      .send({ name: 'Hacked' })
      .expect(404);
    await http().delete(`/api/stores/${storeId}`).set(auth(tokenB)).expect(404);

    const res = await http()
      .get(`/api/stores/${storeId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(res.body.name).toBe('Rina Boutique');
  });

  it('unknown valid uuid is indistinguishable from a foreign store', async () => {
    const unknown = await http()
      .get('/api/stores/00000000-0000-4000-8000-000000000000')
      .set(auth(tokenB))
      .expect(404);
    const foreign = await http()
      .get(`/api/stores/${storeId}`)
      .set(auth(tokenB))
      .expect(404);
    expect(unknown.body).toEqual(foreign.body);
  });

  it('invalid uuid -> 400 (not 500)', async () => {
    for (const method of ['get', 'patch', 'delete'] as const) {
      await http()
        [method]('/api/stores/not-a-uuid')
        .set(auth(tokenA))
        .expect(400);
    }
  });

  it('unauthenticated -> 401 on every route', async () => {
    await http().post('/api/stores').send({ name: 'x' }).expect(401);
    await http().get('/api/stores').expect(401);
    await http().get(`/api/stores/${storeId}`).expect(401);
    await http()
      .patch(`/api/stores/${storeId}`)
      .send({ name: 'x' })
      .expect(401);
    await http().delete(`/api/stores/${storeId}`).expect(401);
  });

  it('owner DELETE removes the store and its data -> 204, then 404', async () => {
    await testDb.pool.query(
      "INSERT INTO products (store_id, sku, name, price) VALUES ($1, 'SAR-1', 'Saree', 100)",
      [storeId],
    );
    await http().delete(`/api/stores/${storeId}`).set(auth(tokenA)).expect(204);
    await http().get(`/api/stores/${storeId}`).set(auth(tokenA)).expect(404);
    const { rows } = await testDb.pool.query(
      'SELECT 1 FROM products WHERE store_id = $1',
      [storeId],
    );
    expect(rows).toHaveLength(0);
  });
});
