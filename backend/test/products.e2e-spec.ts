import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { OpenAiService } from '../src/ai/openai.service';
import { createTestDb, truncateAll } from './helpers/db';
import { FakeOpenAiService } from './helpers/fake-openai.service';

// embedding_status is public; the vector and its source text must never be.
const NO_EMBEDDING_DATA = /embedding(?!_status)/i;

describe('Products catalog (e2e)', () => {
  const testDb = createTestDb();
  let app: INestApplication;
  let tokenA: string;
  let tokenB: string;
  let storeA: string;
  let storeB: string;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const base = (storeId: string) => `/api/stores/${storeId}/products`;
  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'Merchant', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;
  const makeStore = async (token: string, name: string) =>
    (
      await http()
        .post('/api/stores')
        .set(auth(token))
        .send({ name })
        .expect(201)
    ).body.id as string;
  const create = async (body: Record<string, unknown>, storeId = storeA) =>
    (
      await http()
        .post(base(storeId))
        .set(auth(storeId === storeA ? tokenA : tokenB))
        .send(body)
        .expect(201)
    ).body;

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(OpenAiService)
      .useValue(new FakeOpenAiService())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    tokenA = await signup('a@example.com');
    tokenB = await signup('b@example.com');
    storeA = await makeStore(tokenA, 'Store A');
    storeB = await makeStore(tokenB, 'Store B');
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  describe('CRUD', () => {
    let id: string;

    it('creates a product with defaults and no embedding fields', async () => {
      const body = await create({
        name: '  Cotton Saree ',
        price: 1250.5,
        sku: 'SAR-1',
        category: 'Saree',
        description: 'Soft cotton, red border',
        attributes: { color: 'red', sizes: ['M', 'L'], length_m: 5.5 },
        image_url: 'https://example.com/saree.jpg',
      });
      id = body.id;
      expect(body).toMatchObject({
        store_id: storeA,
        name: 'Cotton Saree',
        price: 1250.5,
        sku: 'SAR-1',
        stock_quantity: 0,
        is_active: true,
        attributes: { color: 'red', sizes: ['M', 'L'], length_m: 5.5 },
      });
      expect(JSON.stringify(body)).not.toMatch(NO_EMBEDDING_DATA);
    });

    it('GET /:productId returns it, without embedding', async () => {
      const res = await http()
        .get(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body.id).toBe(id);
      expect(Object.keys(res.body).join()).not.toMatch(NO_EMBEDDING_DATA);
    });

    it('never returns embedding even when one is stored', async () => {
      const vec = `[${new Array(768).fill(0.1).join(',')}]`;
      await testDb.pool.query(
        "UPDATE products SET embedding = $1, embedding_text = 'x' WHERE id = $2",
        [vec, id],
      );
      const one = await http()
        .get(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .expect(200);
      const list = await http().get(base(storeA)).set(auth(tokenA)).expect(200);
      expect(JSON.stringify(one.body)).not.toMatch(NO_EMBEDDING_DATA);
      expect(JSON.stringify(list.body)).not.toMatch(NO_EMBEDDING_DATA);
    });

    it('PATCH updates only the given fields', async () => {
      const res = await http()
        .patch(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .send({ price: 999, category: null })
        .expect(200);
      expect(res.body).toMatchObject({
        price: 999,
        category: null,
        name: 'Cotton Saree',
        sku: 'SAR-1',
      });
      await http()
        .patch(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .send({})
        .expect(400);
    });

    it('DELETE hard-deletes a product with no orders', async () => {
      const res = await http()
        .delete(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toEqual({ id, archived: false });
      await http()
        .get(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .expect(404);
    });

    it('DELETE archives (is_active=false) a product that has order_items', async () => {
      const p = await create({ name: 'Ordered', price: 10, sku: 'ORD-1' });
      const cust = await testDb.pool.query(
        "INSERT INTO customers (store_id, channel, channel_user_id) VALUES ($1, 'playground', 'c1') RETURNING id",
        [storeA],
      );
      const ord = await testDb.pool.query(
        "INSERT INTO orders (store_id, customer_id, order_number, customer_name, phone, delivery_address, total_amount) VALUES ($1, $2, 1, 'N', '017', 'addr', 10) RETURNING id",
        [storeA, cust.rows[0].id],
      );
      await testDb.pool.query(
        "INSERT INTO order_items (order_id, product_id, product_name, unit_price, quantity) VALUES ($1, $2, 'Ordered', 10, 1)",
        [ord.rows[0].id, p.id],
      );

      const res = await http()
        .delete(`${base(storeA)}/${p.id}`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toEqual({ id: p.id, archived: true });
      const after = await http()
        .get(`${base(storeA)}/${p.id}`)
        .set(auth(tokenA))
        .expect(200);
      expect(after.body.is_active).toBe(false);
    });
  });

  describe('validation', () => {
    const valid = { name: 'Thing', price: 5, sku: 'V-1' };
    const bad = (body: Record<string, unknown>) =>
      http().post(base(storeA)).set(auth(tokenA)).send(body).expect(400);

    it('rejects invalid bodies with 400', async () => {
      await bad({ ...valid, name: '' });
      await bad({ ...valid, name: 'x'.repeat(201) });
      await bad({ ...valid, price: 0 });
      await bad({ ...valid, price: -1 });
      await bad({ ...valid, price: 1.234 });
      await bad({ ...valid, price: '5' });
      await bad({ ...valid, stock_quantity: -1 });
      await bad({ ...valid, stock_quantity: 1.5 });
      await bad({ ...valid, sku: '' });
      await bad({ name: 'No price', sku: 'V-2' });
      await bad({ ...valid, attributes: { nested: { a: 1 } } });
      await bad({ ...valid, attributes: { flag: true } });
      await bad({ ...valid, attributes: { list: [1, 2] } });
      await bad({ ...valid, attributes: ['a'] });
    });

    it('ignores a store_id in the body (store comes from the URL)', async () => {
      const body = await create({ ...valid, sku: 'V-3', store_id: storeB });
      expect(body.store_id).toBe(storeA);
    });

    it('invalid product uuid -> 400', async () => {
      await http()
        .get(`${base(storeA)}/nope`)
        .set(auth(tokenA))
        .expect(400);
    });

    it('unauthenticated -> 401', async () => {
      await http().get(base(storeA)).expect(401);
      await http().post(base(storeA)).send(valid).expect(401);
    });
  });

  describe('SKU uniqueness', () => {
    it('same SKU in the same store -> 409 (create and update)', async () => {
      await create({ name: 'One', price: 1, sku: 'DUP-1' });
      const other = await create({ name: 'Two', price: 1, sku: 'DUP-2' });
      await http()
        .post(base(storeA))
        .set(auth(tokenA))
        .send({ name: 'Three', price: 1, sku: 'DUP-1' })
        .expect(409);
      await http()
        .patch(`${base(storeA)}/${other.id}`)
        .set(auth(tokenA))
        .send({ sku: 'DUP-1' })
        .expect(409);
      // Patching a product to its own SKU is fine.
      await http()
        .patch(`${base(storeA)}/${other.id}`)
        .set(auth(tokenA))
        .send({ sku: 'DUP-2', name: 'Two!' })
        .expect(200);
    });

    it('same SKU in a different store is allowed', async () => {
      await create({ name: 'Other store', price: 1, sku: 'DUP-1' }, storeB);
    });
  });

  describe('list, pagination, filters, categories', () => {
    beforeAll(async () => {
      // Fresh store so counts are exact.
      storeA = await makeStore(tokenA, 'Listing Store');
      const items = [
        {
          name: 'Red Saree',
          price: 30,
          sku: 'L-001',
          category: 'Saree',
          stock_quantity: 5,
          description: 'silk',
        },
        {
          name: 'Blue Saree',
          price: 10,
          sku: 'L-002',
          category: 'Saree',
          stock_quantity: 0,
        },
        {
          name: 'Panjabi',
          price: 20,
          sku: 'L-003',
          category: 'Menswear',
          stock_quantity: 2,
          description: 'Red 100% cotton',
        },
        { name: 'Scarf', price: 5, sku: 'L-004', stock_quantity: 9 },
        {
          name: 'Kurti',
          price: 40,
          sku: 'XYZ-9',
          category: 'Kurti',
          stock_quantity: 1,
        },
      ];
      for (const i of items) await create(i);
    });

    const list = async (qs = '') =>
      (
        await http()
          .get(`${base(storeA)}${qs}`)
          .set(auth(tokenA))
          .expect(200)
      ).body;
    const names = (b: { items: { name: string }[] }) =>
      b.items.map((i) => i.name);

    it('defaults: page 1, pageSize 20, total', async () => {
      const b = await list();
      expect(b).toMatchObject({ total: 5, page: 1, pageSize: 20 });
      expect(b.items).toHaveLength(5);
    });

    it('paginates', async () => {
      const p1 = await list('?sort=name&pageSize=2&page=1');
      const p2 = await list('?sort=name&pageSize=2&page=2');
      const p3 = await list('?sort=name&pageSize=2&page=3');
      const p4 = await list('?sort=name&pageSize=2&page=4');
      expect(names(p1)).toEqual(['Blue Saree', 'Kurti']);
      expect(names(p2)).toEqual(['Panjabi', 'Red Saree']);
      expect(names(p3)).toEqual(['Scarf']);
      expect(p4.items).toEqual([]);
      expect(p1.total).toBe(5);
    });

    it('rejects pageSize > 100 and page < 1', async () => {
      await http()
        .get(`${base(storeA)}?pageSize=101`)
        .set(auth(tokenA))
        .expect(400);
      await http()
        .get(`${base(storeA)}?page=0`)
        .set(auth(tokenA))
        .expect(400);
      await http()
        .get(`${base(storeA)}?sort=bogus`)
        .set(auth(tokenA))
        .expect(400);
      const ok = await list('?pageSize=100');
      expect(ok.pageSize).toBe(100);
    });

    it('q matches name, description and sku, case-insensitively', async () => {
      expect(names(await list('?q=saree&sort=name'))).toEqual([
        'Blue Saree',
        'Red Saree',
      ]);
      // "red" hits Red Saree (name) and Panjabi (description)
      expect(names(await list('?q=RED&sort=name'))).toEqual([
        'Panjabi',
        'Red Saree',
      ]);
      expect(names(await list('?q=xyz'))).toEqual(['Kurti']);
    });

    it('q treats % and _ literally', async () => {
      expect(names(await list('?q=100%25'))).toEqual(['Panjabi']);
      expect((await list('?q=%25')).total).toBe(1);
      expect((await list('?q=L_001')).total).toBe(0);
    });

    it('filters by category and inStock', async () => {
      expect((await list('?category=Saree')).total).toBe(2);
      expect(names(await list('?inStock=false'))).toEqual(['Blue Saree']);
      expect((await list('?inStock=true')).total).toBe(4);
      expect(names(await list('?category=Saree&inStock=true'))).toEqual([
        'Red Saree',
      ]);
      await http()
        .get(`${base(storeA)}?inStock=maybe`)
        .set(auth(tokenA))
        .expect(400);
    });

    it('sorts by name, price, stock, updated (with order)', async () => {
      expect(names(await list('?sort=price'))).toEqual([
        'Scarf',
        'Blue Saree',
        'Panjabi',
        'Red Saree',
        'Kurti',
      ]);
      expect(names(await list('?sort=price&order=desc'))[0]).toBe('Kurti');
      expect(names(await list('?sort=stock&order=desc'))[0]).toBe('Scarf');
      expect(names(await list('?sort=name&order=desc'))[0]).toBe('Scarf');
      // updated defaults to newest first
      expect(names(await list('?sort=updated'))[0]).toBe('Kurti');
    });

    it('GET /categories returns distinct non-null categories, sorted', async () => {
      const res = await http()
        .get(`${base(storeA)}/categories`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toEqual(['Kurti', 'Menswear', 'Saree']);
    });
  });

  describe('stock', () => {
    let id: string;
    const patchStock = (body: Record<string, unknown>, pid = id) =>
      http()
        .patch(`${base(storeA)}/${pid}/stock`)
        .set(auth(tokenA))
        .send(body);

    beforeAll(async () => {
      id = (
        await create({
          name: 'Stocked',
          price: 3,
          sku: 'STK-1',
          stock_quantity: 10,
        })
      ).id;
    });

    it('set', async () => {
      const res = await patchStock({ set: 25 }).expect(200);
      expect(res.body.stock_quantity).toBe(25);
    });

    it('adjust up and down', async () => {
      expect(
        (await patchStock({ adjust: 5 }).expect(200)).body.stock_quantity,
      ).toBe(30);
      expect(
        (await patchStock({ adjust: -30 }).expect(200)).body.stock_quantity,
      ).toBe(0);
    });

    it('adjust that would go negative -> 409 and stock unchanged', async () => {
      await patchStock({ adjust: -1 }).expect(409);
      const res = await http()
        .get(`${base(storeA)}/${id}`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body.stock_quantity).toBe(0);
    });

    it('set to a negative number -> 400 (never below 0)', async () => {
      await patchStock({ set: -1 }).expect(400);
    });

    it('requires exactly one of set / adjust', async () => {
      await patchStock({}).expect(400);
      await patchStock({ set: 1, adjust: 1 }).expect(400);
      await patchStock({ adjust: 1.5 }).expect(400);
    });

    it('concurrent adjusts never push stock below 0', async () => {
      await patchStock({ set: 3 }).expect(200);
      const results = await Promise.all(
        Array.from({ length: 6 }, () => patchStock({ adjust: -1 })),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(3);
      expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    });

    it('unknown product -> 404', async () => {
      await patchStock(
        { adjust: 1 },
        '00000000-0000-4000-8000-000000000000',
      ).expect(404);
    });
  });

  describe('tenant isolation', () => {
    let aProduct: string;
    let bProduct: string;

    beforeAll(async () => {
      aProduct = (
        await create({
          name: 'A secret',
          price: 7,
          sku: 'ISO-1',
          stock_quantity: 4,
        })
      ).id;
      bProduct = (
        await create({ name: 'B own', price: 7, sku: 'ISO-1' }, storeB)
      ).id;
    });

    it("B can't read, update, adjust stock or delete A's product by id (404)", async () => {
      // via B's own store URL
      const own = base(storeB);
      await http().get(`${own}/${aProduct}`).set(auth(tokenB)).expect(404);
      await http()
        .patch(`${own}/${aProduct}`)
        .set(auth(tokenB))
        .send({ name: 'Hacked' })
        .expect(404);
      await http()
        .patch(`${own}/${aProduct}/stock`)
        .set(auth(tokenB))
        .send({ set: 0 })
        .expect(404);
      await http().delete(`${own}/${aProduct}`).set(auth(tokenB)).expect(404);
      // via A's store URL
      const a = base(storeA);
      await http().get(`${a}/${aProduct}`).set(auth(tokenB)).expect(404);
      await http().get(a).set(auth(tokenB)).expect(404);
      await http().get(`${a}/categories`).set(auth(tokenB)).expect(404);
      await http()
        .post(a)
        .set(auth(tokenB))
        .send({ name: 'x', price: 1, sku: 'x' })
        .expect(404);
      await http()
        .patch(`${a}/${aProduct}`)
        .set(auth(tokenB))
        .send({ name: 'Hacked' })
        .expect(404);
      await http()
        .patch(`${a}/${aProduct}/stock`)
        .set(auth(tokenB))
        .send({ set: 0 })
        .expect(404);
      await http().delete(`${a}/${aProduct}`).set(auth(tokenB)).expect(404);

      const res = await http()
        .get(`${a}/${aProduct}`)
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toMatchObject({ name: 'A secret', stock_quantity: 4 });
    });

    it("A can't touch B's product through A's own store URL", async () => {
      const a = base(storeA);
      await http().get(`${a}/${bProduct}`).set(auth(tokenA)).expect(404);
      await http()
        .patch(`${a}/${bProduct}`)
        .set(auth(tokenA))
        .send({ name: 'Hacked' })
        .expect(404);
      await http().delete(`${a}/${bProduct}`).set(auth(tokenA)).expect(404);
      const res = await http()
        .get(`${base(storeB)}/${bProduct}`)
        .set(auth(tokenB))
        .expect(200);
      expect(res.body.name).toBe('B own');
    });

    it("lists contain only the store's own products", async () => {
      const res = await http().get(base(storeB)).set(auth(tokenB)).expect(200);
      expect(
        res.body.items.every(
          (i: { store_id: string }) => i.store_id === storeB,
        ),
      ).toBe(true);
      const cats = await http()
        .get(`${base(storeB)}/categories`)
        .set(auth(tokenB))
        .expect(200);
      expect(cats.body).toEqual([]);
    });
  });
});
