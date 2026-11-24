import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { FALLBACK_REPLY } from '../src/ai/prompts';
import { AppModule } from '../src/app.module';
import { createTestDb, truncateAll } from './helpers/db';
import { FakeOpenAiService } from './helpers/fake-openai.service';

/** Part 15: analytics summary. Fixture dates sit around the Asia/Dhaka (UTC+6) midnight. */
describe('Analytics summary (e2e)', () => {
  const testDb = createTestDb();
  let app: INestApplication;
  let tokenA: string;
  let tokenB: string;
  let storeA: string;
  let storeB: string;
  let emptyStore: string;
  const range = '?from=2026-03-01&to=2026-03-05';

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
  const createStore = async (token: string, name: string) =>
    (
      await http()
        .post('/api/stores')
        .set(auth(token))
        .send({ name })
        .expect(201)
    ).body.id as string;
  const summary = (store: string, qs = range, token = tokenA) =>
    http().get(`/api/stores/${store}/analytics/summary${qs}`).set(auth(token));

  const addProduct = async (
    store: string,
    sku: string,
    stock: number,
    active = true,
  ) =>
    (
      await query<{ id: string }>(
        `INSERT INTO products (store_id, name, price, sku, stock_quantity, is_active)
         VALUES ($1, $2, 500, $2, $3, $4) RETURNING id`,
        [store, sku, stock, active],
      )
    )[0].id;
  const addCustomer = async (store: string, uid: string) =>
    (
      await query<{ id: string }>(
        `INSERT INTO customers (store_id, channel, channel_user_id)
         VALUES ($1, 'playground', $2) RETURNING id`,
        [store, uid],
      )
    )[0].id;
  const addConversation = async (
    store: string,
    customer: string,
    createdAt: string,
  ) =>
    (
      await query<{ id: string }>(
        `INSERT INTO conversations (store_id, customer_id, channel, created_at)
         VALUES ($1, $2, 'playground', $3) RETURNING id`,
        [store, customer, createdAt],
      )
    )[0].id;
  let orderNo = 0;
  const addOrder = async (
    store: string,
    customer: string,
    conversation: string | null,
    status: string,
    total: number,
    createdAt: string,
    items: [string, number, number][],
  ) => {
    const [o] = await query<{ id: string }>(
      `INSERT INTO orders (store_id, customer_id, conversation_id, order_number, status,
         customer_name, phone, delivery_address, total_amount, created_at)
       VALUES ($1, $2, $3, $4, $5, 'N', '01700000000', 'Addr', $6, $7) RETURNING id`,
      [store, customer, conversation, ++orderNo, status, total, createdAt],
    );
    for (const [productId, qty, unit] of items) {
      await query(
        `INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity)
         SELECT $1, id, name, $3, $4 FROM products WHERE id = $2`,
        [o.id, productId, unit, qty],
      );
    }
  };
  const addMessage = (
    store: string,
    conversation: string,
    role: 'customer' | 'assistant',
    content: string,
    createdAt: string,
    metadata: object | null = null,
  ) =>
    query(
      `INSERT INTO messages (store_id, conversation_id, role, content, metadata, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        store,
        conversation,
        role,
        content,
        metadata && JSON.stringify(metadata),
        createdAt,
      ],
    );

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue(new FakeOpenAiService())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();

    tokenA = await signup('an-a@example.com');
    tokenB = await signup('an-b@example.com');
    storeA = await createStore(tokenA, 'A Store');
    emptyStore = await createStore(tokenA, 'Empty Store');
    storeB = await createStore(tokenB, 'B Store');

    // Active stock 3, 0, 20, 5 (boundary), 6, plus one inactive product.
    const p1 = await addProduct(storeA, 'P1', 3);
    const p2 = await addProduct(storeA, 'P2', 0);
    const p3 = await addProduct(storeA, 'P3', 20);
    const p4 = await addProduct(storeA, 'P4', 1, false);
    const p5 = await addProduct(storeA, 'P5', 5);
    const p6 = await addProduct(storeA, 'P6', 6);

    const cu = await Promise.all(
      [1, 2, 3, 4].map((i) => addCustomer(storeA, `u${i}`)),
    );
    const c1 = await addConversation(storeA, cu[0], '2026-03-02T04:00:00Z');
    const c2 = await addConversation(storeA, cu[1], '2026-03-03T04:00:00Z');
    const c3 = await addConversation(storeA, cu[2], '2026-03-04T04:00:00Z'); // cancelled order only
    const c4 = await addConversation(storeA, cu[3], '2026-03-10T04:00:00Z'); // out of range

    // Mar 1 00:30 Dhaka (still Feb 28 in UTC): inside the range, bucketed on Mar 1.
    await addOrder(
      storeA,
      cu[0],
      c1,
      'confirmed',
      1000,
      '2026-02-28T18:30:00Z',
      [[p1, 2, 500]],
    );
    // Mar 2 01:00 Dhaka (Mar 1 19:00 UTC): bucketed on Mar 2.
    await addOrder(
      storeA,
      cu[1],
      c2,
      'delivered',
      2000,
      '2026-03-01T19:00:00Z',
      [
        [p1, 1, 500],
        [p3, 3, 500],
      ],
    );
    await addOrder(
      storeA,
      cu[2],
      null,
      'shipped',
      600,
      '2026-03-03T06:00:00Z',
      [
        [p3, 1, 600],
        [p2, 1, 10],
        [p4, 1, 10],
        [p5, 1, 10],
        [p6, 1, 10],
      ],
    );
    await addOrder(
      storeA,
      cu[2],
      c3,
      'cancelled',
      9999,
      '2026-03-03T07:00:00Z',
      [[p2, 5, 500]],
    );
    // Mar 6 00:30 Dhaka: just outside the range.
    await addOrder(
      storeA,
      cu[0],
      c1,
      'confirmed',
      777,
      '2026-03-05T18:30:00Z',
      [[p3, 1, 777]],
    );

    for (const [c, at] of [
      [c1, '2026-03-02T04:00:01Z'],
      [c1, '2026-03-02T04:01:00Z'],
      [c2, '2026-03-03T04:00:01Z'],
      [c2, '2026-03-03T04:01:00Z'],
      [c4, '2026-03-10T04:00:01Z'],
    ] as const) {
      await addMessage(storeA, c, 'customer', 'hi', at);
    }
    const reply = (
      c: string,
      at: string,
      metadata: object | null,
      content = 'ok',
    ) => addMessage(storeA, c, 'assistant', content, at, metadata);
    await reply(c1, '2026-03-02T04:00:02Z', { timings: { totalMs: 1000 } });
    await reply(c1, '2026-03-02T04:01:02Z', { timings: { totalMs: 2000 } });
    await reply(c2, '2026-03-03T04:00:02Z', { timings: { totalMs: 3000 } });
    // endToEndMs wins over totalMs when present.
    await reply(c2, '2026-03-03T04:01:02Z', {
      timings: { totalMs: 500, endToEndMs: 4000 },
    });
    await reply(c3, '2026-03-04T04:00:02Z', { fallback: true }, FALLBACK_REPLY);
    await reply(c3, '2026-03-04T04:01:02Z', null, FALLBACK_REPLY); // empty model reply fallback
    await reply(c4, '2026-03-10T04:00:02Z', { timings: { totalMs: 99999 } }); // out of range

    // Another store's data must never leak in.
    const pb = await addProduct(storeB, 'PB', 1);
    const cb = await addCustomer(storeB, 'ub');
    const cvb = await addConversation(storeB, cb, '2026-03-02T04:00:00Z');
    await addOrder(storeB, cb, cvb, 'confirmed', 5555, '2026-03-02T05:00:00Z', [
      [pb, 9, 100],
    ]);
    await addMessage(storeB, cvb, 'customer', 'hi', '2026-03-02T05:00:00Z');
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('computes sales excluding cancelled orders, bucketed by Dhaka day', async () => {
    const { body } = await summary(storeA).expect(200);
    expect(body).toMatchObject({
      from: '2026-03-01',
      to: '2026-03-05',
      timezone: 'Asia/Dhaka',
    });
    expect(body.sales.totalOrders).toBe(3);
    expect(body.sales.revenue).toBe(3600);
    expect(body.sales.averageOrderValue).toBe(1200);
    expect(body.sales.ordersByDay).toEqual([
      { date: '2026-03-01', orders: 1, revenue: 1000 },
      { date: '2026-03-02', orders: 1, revenue: 2000 },
      { date: '2026-03-03', orders: 1, revenue: 600 },
      { date: '2026-03-04', orders: 0, revenue: 0 },
      { date: '2026-03-05', orders: 0, revenue: 0 },
    ]);
  });

  it('returns the top 5 products by quantity sold', async () => {
    const { body } = await summary(storeA).expect(200);
    const top = body.sales.topProducts;
    expect(top).toHaveLength(5);
    expect(top[0]).toMatchObject({ name: 'P3', quantity: 4, revenue: 2100 });
    expect(top[1]).toMatchObject({ name: 'P1', quantity: 3, revenue: 1500 });
    expect(top[0].productId).toEqual(expect.any(String));
    // The cancelled order's 5x P2 must not count (P2 sold once in a live order).
    expect(top.find((p: any) => p.name === 'P2')?.quantity ?? 1).toBe(1);
  });

  it('reports inventory for active products, independent of the range', async () => {
    const { body } = await summary(storeA).expect(200);
    expect(body.inventory.totalProducts).toBe(5);
    expect(body.inventory.outOfStockCount).toBe(1);
    expect(
      body.inventory.lowStock.map((p: any) => [p.name, p.stockQuantity]),
    ).toEqual([
      ['P2', 0],
      ['P1', 3],
      ['P5', 5],
    ]);
    expect(body.inventory.lowStock[0]).toMatchObject({
      sku: 'P2',
      productId: expect.any(String),
    });
  });

  it('reports bot numbers: conversion, response times and fallback rate', async () => {
    const { body } = await summary(storeA).expect(200);
    expect(body.bot).toEqual({
      conversations: 3,
      customerMessages: 4,
      conversionRate: 0.6667, // c1 and c2 have a live order; c3 only a cancelled one
      avgResponseMs: 2500, // 1000, 2000, 3000, 4000
      p95ResponseMs: 3850, // percentile_cont(0.95) over the same four values
      fallbackRate: 0.3333, // 2 of 6 replies
    });
  });

  it('returns zeros, zero-filled days and nulls for a store with no data', async () => {
    const { body } = await summary(emptyStore).expect(200);
    expect(body.sales).toMatchObject({
      totalOrders: 0,
      revenue: 0,
      averageOrderValue: 0,
      topProducts: [],
    });
    expect(body.sales.ordersByDay).toHaveLength(5);
    expect(body.inventory).toEqual({
      lowStock: [],
      outOfStockCount: 0,
      totalProducts: 0,
    });
    expect(body.bot).toEqual({
      conversations: 0,
      customerMessages: 0,
      conversionRate: null,
      avgResponseMs: null,
      p95ResponseMs: null,
      fallbackRate: null,
    });
  });

  it('never mixes in another store', async () => {
    const { body } = await summary(storeB, range, tokenB).expect(200);
    expect(body.sales).toMatchObject({ totalOrders: 1, revenue: 5555 });
    expect(body.bot).toMatchObject({
      conversations: 1,
      customerMessages: 1,
      conversionRate: 1,
    });
    expect(body.inventory.totalProducts).toBe(1);
  });

  it('defaults to the last 30 days ending today in Dhaka', async () => {
    const { body } = await summary(storeA, '').expect(200);
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
    }).format(new Date());
    expect(body.to).toBe(today);
    expect(body.sales.ordersByDay).toHaveLength(30);
    expect(body.sales.ordersByDay[29].date).toBe(today);
    expect(body.sales.ordersByDay[0].date).toBe(body.from);
  });

  it('validates the range and enforces store access', async () => {
    await summary(storeA, '?from=2026-03-05&to=2026-03-01').expect(400);
    await summary(storeA, '?from=nope').expect(400);
    await summary(storeA, '?from=2020-01-01&to=2026-01-01').expect(400);
    const other = await summary(storeA, range, tokenB);
    expect([403, 404]).toContain(other.status);
    await http().get(`/api/stores/${storeA}/analytics/summary`).expect(401);
  });
});
