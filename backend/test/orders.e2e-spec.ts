import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { AppModule } from '../src/app.module';
import { ChatService } from '../src/core/chat.service';
import {
  OrdersService,
  OutOfStockError,
} from '../src/modules/orders/orders.service';
import { createTestDb, truncateAll } from './helpers/db';
import {
  FakeOpenAiService,
  fakeEmbedding,
  turn,
} from './helpers/fake-openai.service';

/** Part 10: ordering inside the chat, stock safety and the merchant orders API. */
describe('Orders (e2e)', () => {
  const testDb = createTestDb();
  const openai = new FakeOpenAiService();
  let app: INestApplication;
  let chat: ChatService;
  let orders: OrdersService;
  let token: string;
  let storeId: string;
  let otherStoreId: string;
  let panjabiId: string;
  let scarfId: string;
  let foreignId: string;

  const http = () => request(app.getHttpServer());
  const auth = (t = token) => ({ Authorization: `Bearer ${t}` });
  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => (await testDb.pool.query(sql, params)).rows as T[];

  async function addProduct(
    store: string,
    p: {
      sku: string;
      name: string;
      embedAs: string;
      price?: number;
      stock?: number;
      attributes?: Record<string, unknown>;
    },
  ) {
    const [row] = await query<{ id: string }>(
      `INSERT INTO products (store_id, name, price, sku, stock_quantity, attributes, embedding)
       VALUES ($1, $2, $3, $4, $5, $6, $7::vector) RETURNING id`,
      [
        store,
        p.name,
        p.price ?? 1200,
        p.sku,
        p.stock ?? 5,
        JSON.stringify(p.attributes ?? { sizes: ['M', 'L'] }),
        `[${fakeEmbedding(p.embedAs).join(',')}]`,
      ],
    );
    return row.id;
  }

  const stockOf = async (id: string) =>
    (
      await query<{ stock_quantity: number }>(
        'SELECT stock_quantity FROM products WHERE id = $1',
        [id],
      )
    )[0].stock_quantity;
  const orderCount = async (store = storeId) =>
    (
      await query<{ n: number }>(
        'SELECT count(*)::int AS n FROM orders WHERE store_id = $1',
        [store],
      )
    )[0].n;
  const convOf = async (session: string) =>
    (
      await query<{ state: string; state_data: Record<string, any> }>(
        `SELECT c.state, c.state_data FROM conversations c
           JOIN customers u ON u.id = c.customer_id
          WHERE u.channel_user_id = $1`,
        [session],
      )
    )[0];

  /** Queues the model's turns, then sends the customer's texts one by one. */
  async function converse(
    session: string,
    steps: [text: string, modelTurn: ReturnType<typeof turn>][],
  ) {
    const replies: string[] = [];
    for (const [text, modelTurn] of steps) {
      openai.jsonQueue = [modelTurn];
      const res = await chat.handleIncomingMessage({
        storeId,
        channel: 'playground',
        channelUserId: session,
        text,
        receivedAt: new Date(),
      });
      replies.push(res.text);
    }
    return replies;
  }

  const fullOrder = (over: Record<string, string | number | null> = {}) =>
    turn('Got it.', 'order', {
      productId: panjabiId,
      quantity: 2,
      size: 'L',
      customerName: 'Rahim',
      phone: '01712345678',
      address: 'House 5, Road 3, Dhanmondi, Dhaka',
      ...over,
    });

  const signup = async (email: string) =>
    (
      await http()
        .post('/api/auth/signup')
        .send({ name: 'M', email, password: 'correct-horse' })
        .expect(201)
    ).body.token as string;
  const mkStore = async (name: string, t = token) =>
    (await http().post('/api/stores').set(auth(t)).send({ name }).expect(201))
      .body.id as string;

  async function newCustomer(store: string, channelUserId: string) {
    const [c] = await query<{ id: string }>(
      `INSERT INTO customers (store_id, channel, channel_user_id)
       VALUES ($1, 'playground', $2) RETURNING id`,
      [store, channelUserId],
    );
    return c.id;
  }
  const placeInput = (customerId: string, productId: string, quantity = 1) => ({
    customerId,
    productId,
    quantity,
    size: 'M',
    customerName: 'Test Buyer',
    phone: '01912345678',
    address: '12 Test Road, Dhaka',
  });

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue(openai)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    chat = app.get(ChatService);
    orders = app.get(OrdersService);

    token = await signup('orders@example.com');
    storeId = await mkStore('Deshi Threads');
    otherStoreId = await mkStore('Rival Store');

    panjabiId = await addProduct(storeId, {
      sku: 'PJ-1',
      name: 'Blue Panjabi',
      embedAs: 'blue panjabi',
      stock: 100,
    });
    scarfId = await addProduct(storeId, {
      sku: 'SC-1',
      name: 'Red Scarf',
      embedAs: 'red scarf',
      stock: 0,
      attributes: {},
    });
    await addProduct(storeId, {
      sku: 'SC-2',
      name: 'Red Scarf Silk',
      embedAs: 'silk scarf',
      price: 900,
      stock: 3,
      attributes: {},
    });
    foreignId = await addProduct(otherStoreId, {
      sku: 'RV-1',
      name: 'Rival Kurta',
      embedAs: 'blue panjabi',
    });
  });

  beforeEach(() => openai.reset());

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  describe('chat ordering', () => {
    it('TC-08/TC-09: a scripted conversation places the right order and decrements stock', async () => {
      const before = await stockOf(panjabiId);
      const script: [string, ReturnType<typeof turn>][] = [
        [
          'I want 2 blue panjabi',
          turn('Which size?', 'order', { productId: panjabiId, quantity: 2 }),
        ],
        [
          'l',
          turn('Your name, phone and address?', 'provide_details', {
            size: 'l',
          }),
        ],
        [
          'Rahim, 01712-345678, House 5, Road 3, Dhanmondi, Dhaka',
          turn('Thanks Rahim!', 'provide_details', {
            customerName: 'Rahim',
            phone: '01712-345678',
            address: 'House 5, Road 3, Dhanmondi, Dhaka',
          }),
        ],
      ];
      const replies: string[] = [];
      for (const [text, modelTurn] of script) {
        openai.jsonQueue = [modelTurn];
        const res = await http()
          .post(`/api/stores/${storeId}/playground/chat`)
          .set(auth())
          .send({ sessionId: 'tc08', text })
          .expect(200);
        replies.push(res.body.reply);
      }
      expect(replies[0]).toBe('Which size?');
      expect(replies[1]).toBe('Your name, phone and address?');
      // Deterministic summary from DB data, then the confirmation question.
      expect(replies[2]).toContain('Thanks Rahim!');
      expect(replies[2]).toContain('Product: Blue Panjabi (Size: L)');
      expect(replies[2]).toContain('Quantity: 2 x 1200 BDT');
      expect(replies[2]).toContain('Total: 2400 BDT');
      expect(replies[2]).toContain('Phone: 01712345678');
      expect(replies[2]).toContain('Confirm? (yes/no)');
      expect((await convOf('tc08')).state).toBe('confirming_order');
      expect(await orderCount()).toBe(0);
      expect(await stockOf(panjabiId)).toBe(before);

      openai.jsonQueue = [turn('Placing it now', 'confirm')];
      const done = await http()
        .post(`/api/stores/${storeId}/playground/chat`)
        .set(auth())
        .send({ sessionId: 'tc08', text: 'yes' })
        .expect(200);
      expect(done.body.reply).toContain('order #1');
      expect(done.body.reply).toContain('2400 BDT');

      const [order] = await query<any>(
        'SELECT * FROM orders WHERE store_id = $1',
        [storeId],
      );
      expect(order).toMatchObject({
        order_number: 1,
        status: 'confirmed',
        customer_name: 'Rahim',
        phone: '01712345678',
        delivery_address: 'House 5, Road 3, Dhanmondi, Dhaka',
        total_amount: '2400.00',
      });
      const items = await query<any>(
        'SELECT * FROM order_items WHERE order_id = $1',
        [order.id],
      );
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        product_id: panjabiId,
        product_name: 'Blue Panjabi',
        unit_price: '1200.00',
        quantity: 2,
        size: 'L',
      });
      expect(await stockOf(panjabiId)).toBe(before - 2); // TC-09
      const customer = await query<any>(
        `SELECT display_name, phone, address FROM customers WHERE channel_user_id = 'tc08'`,
      );
      expect(customer[0]).toMatchObject({
        display_name: 'Rahim',
        phone: '01712345678',
      });
      const conv = await convOf('tc08');
      expect(conv.state).toBe('browsing');
      expect(conv.state_data.draftOrder).toBeUndefined();
    });

    it('pre-fills details from the customer record and asks to confirm them', async () => {
      // 'tc08' ordered before, so phone + address are on file.
      const before = await orderCount();
      const [r1, r2] = await converse('tc08', [
        [
          'blue panjabi abar nibo',
          turn('Which size?', 'order', { productId: panjabiId, quantity: 1 }),
        ],
        ['M', turn('Great.', 'provide_details', { size: 'M' })],
      ]);
      expect(r1).toBe('Which size?');
      // Name, phone and address are all on file: asked once, by the backend.
      expect(r2).toContain('01712345678');
      expect(r2).toContain('House 5, Road 3, Dhanmondi, Dhaka');
      expect(r2).toContain('Thik ache?');
      expect((await convOf('tc08')).state).toBe('collecting_order');
      // Customer says yes: straight to the summary (Banglish -> Banglish question).
      const [r3] = await converse('tc08', [['hya', turn('Ok', 'confirm')]]);
      expect(r3).toContain('Order summary');
      expect(r3).toContain('Confirm korben? (hya/na)');
      expect(await orderCount()).toBe(before);
    });

    it('lets the model see the last 3 orders of this customer only', async () => {
      await converse('tc08', [
        ['amar order er ki obostha?', turn('Shipped soon.', 'order_status')],
      ]);
      const { system } = openai.jsonCalls[openai.jsonCalls.length - 1];
      expect(system).toContain('#1 | status: confirmed');
      expect(system).toContain('2 x Blue Panjabi L');
      await converse('stranger', [
        ['order status?', turn('None.', 'order_status')],
      ]);
      const last = openai.jsonCalls[openai.jsonCalls.length - 1].system;
      expect(last).not.toContain('#1 | status');
    });

    it('re-asks an invalid phone number and does not save it', async () => {
      const [reply] = await converse('bad-phone', [
        ['blue panjabi', fullOrder({ phone: '12345' })],
      ]);
      expect(reply).toContain('01XXXXXXXXX');
      const conv = await convOf('bad-phone');
      expect(conv.state).toBe('collecting_order');
      expect(conv.state_data.draftOrder.phone).toBeUndefined();

      const [ok] = await converse('bad-phone', [
        [
          '01812345678',
          turn('Thanks', 'provide_details', { phone: '+8801812345678' }),
        ],
      ]);
      expect(ok).toContain('Phone: 01812345678');
      expect((await convOf('bad-phone')).state).toBe('confirming_order');
    });

    it('validates quantity, address and variants', async () => {
      const [q] = await converse('bad-qty', [
        ['blue panjabi', fullOrder({ quantity: 11 })],
      ]);
      expect(q).toContain('between 1 and 10');
      const [a] = await converse('bad-addr', [
        ['blue panjabi', fullOrder({ address: 'Dhaka' })],
      ]);
      expect(a).toContain('fuller delivery address');
      const [s] = await converse('bad-size', [
        ['blue panjabi', fullOrder({ size: 'XXL' })],
      ]);
      expect(s).toContain('Options: M, L');
      for (const session of ['bad-qty', 'bad-addr', 'bad-size']) {
        expect((await convOf(session)).state).toBe('collecting_order');
      }
    });

    it("rejects a productId from another store and one that wasn't in PRODUCT DATA", async () => {
      const [reply] = await converse('foreign', [
        ['blue panjabi', fullOrder({ productId: foreignId })],
      ]);
      expect(reply).toContain("couldn't find that product");
      const conv = await convOf('foreign');
      expect(conv.state_data.draftOrder.productId).toBeUndefined();

      // A real, active product of this store that the customer never asked about.
      const [reply2] = await converse('foreign2', [
        ['xylophone lessons', fullOrder({ productId: scarfId })],
      ]);
      expect(reply2).toContain("couldn't find that product");
      expect(await orderCount(otherStoreId)).toBe(0);
    });

    it('cancel clears the draft and goes back to browsing', async () => {
      await converse('cancel-me', [['blue panjabi', fullOrder()]]);
      expect((await convOf('cancel-me')).state).toBe('confirming_order');
      const before = await orderCount();
      await converse('cancel-me', [['na thak', turn('No problem.', 'cancel')]]);
      const conv = await convOf('cancel-me');
      expect(conv.state).toBe('browsing');
      expect(conv.state_data.draftOrder).toBeUndefined();
      expect(await orderCount()).toBe(before);
    });

    it('a "confirm" that also changes a field re-shows the summary instead of ordering', async () => {
      await converse('change-me', [['blue panjabi', fullOrder()]]);
      const before = await orderCount();
      const [reply] = await converse('change-me', [
        ['yes but 3 pieces', turn('Sure', 'confirm', { quantity: 3 })],
      ]);
      expect(reply).toContain('Total: 3600 BDT');
      expect(reply).toContain('Confirm? (yes/no)');
      expect(await orderCount()).toBe(before);
    });

    it('never orders on "confirm" unless a summary was shown first', async () => {
      const before = await orderCount();
      await converse('eager', [
        [
          'yes',
          turn('Great!', 'confirm', { productId: panjabiId, quantity: 1 }),
        ],
      ]);
      expect((await convOf('eager')).state).toBe('browsing');
      expect(await orderCount()).toBe(before);
    });

    it('TC-10: out of stock is refused with in-stock alternatives, and the draft stays', async () => {
      const [reply] = await converse('oos', [
        ['red scarf', fullOrder({ productId: scarfId, size: null })],
      ]);
      expect(reply).toContain('"Red Scarf" is out of stock');
      expect(reply).toContain('Red Scarf Silk - 900 BDT (3 in stock)');
      expect(reply).not.toContain('Red Scarf - 0');
      expect(await stockOf(scarfId)).toBe(0);
      expect(
        await query('SELECT 1 FROM order_items WHERE product_id = $1', [
          scarfId,
        ]),
      ).toHaveLength(0);
      const conv = await convOf('oos');
      expect(conv.state).toBe('collecting_order');
      expect(conv.state_data.draftOrder).toMatchObject({
        quantity: 2,
        customerName: 'Rahim',
      });
      expect(conv.state_data.draftOrder.productId).toBeUndefined();
    });

    it('stock that runs out between the summary and "yes" is refused too', async () => {
      const limited = await addProduct(storeId, {
        sku: 'LM-1',
        name: 'Limited Shawl',
        embedAs: 'limited shawl',
        stock: 2,
        attributes: {},
      });
      await converse('late-oos', [
        [
          'limited shawl',
          fullOrder({ productId: limited, quantity: 2, size: null }),
        ],
      ]);
      expect((await convOf('late-oos')).state).toBe('confirming_order');
      await query('UPDATE products SET stock_quantity = 1 WHERE id = $1', [
        limited,
      ]);
      const before = await orderCount();
      const [reply] = await converse('late-oos', [
        ['yes', turn('Ok', 'confirm')],
      ]);
      expect(reply).toContain('only 1 of "Limited Shawl" left');
      expect(await orderCount()).toBe(before);
      expect(await stockOf(limited)).toBe(1);
    });
  });

  describe('OrdersService.placeOrder', () => {
    it('TC-10: refuses a product with stock 0 and writes nothing', async () => {
      const customerId = await newCustomer(storeId, 'direct-oos');
      const before = await orderCount();
      await expect(
        orders.placeOrder(storeId, placeInput(customerId, scarfId)),
      ).rejects.toBeInstanceOf(OutOfStockError);
      expect(await orderCount()).toBe(before);
      expect(await stockOf(scarfId)).toBe(0);
    });

    it("refuses another store's product and inactive products", async () => {
      const customerId = await newCustomer(storeId, 'direct-foreign');
      await expect(
        orders.placeOrder(storeId, placeInput(customerId, foreignId)),
      ).rejects.toBeInstanceOf(OutOfStockError);
      const inactive = await addProduct(storeId, {
        sku: 'IN-1',
        name: 'Hidden Item',
        embedAs: 'hidden',
      });
      await query('UPDATE products SET is_active = false WHERE id = $1', [
        inactive,
      ]);
      await expect(
        orders.placeOrder(storeId, placeInput(customerId, inactive)),
      ).rejects.toBeInstanceOf(OutOfStockError);
      expect(await stockOf(foreignId)).toBe(5);
    });

    it('TC-11: two concurrent orders for the last unit -> exactly one wins', async () => {
      const last = await addProduct(storeId, {
        sku: 'LAST-1',
        name: 'Last One',
        embedAs: 'last one',
        stock: 1,
      });
      const c1 = await newCustomer(storeId, 'race-1');
      const c2 = await newCustomer(storeId, 'race-2');
      const results = await Promise.allSettled([
        orders.placeOrder(storeId, placeInput(c1, last)),
        orders.placeOrder(storeId, placeInput(c2, last)),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failed = results.find((r) => r.status === 'rejected') as
        PromiseRejectedResult | undefined;
      expect(failed?.reason).toBeInstanceOf(OutOfStockError);
      expect(await stockOf(last)).toBe(0);
      const rows = await query(
        'SELECT 1 FROM order_items WHERE product_id = $1',
        [last],
      );
      expect(rows).toHaveLength(1);
    });

    it('stock never goes negative under many concurrent orders', async () => {
      const scarce = await addProduct(storeId, {
        sku: 'SCARCE-1',
        name: 'Scarce',
        embedAs: 'scarce',
        stock: 3,
      });
      const customers = await Promise.all(
        [1, 2, 3, 4, 5, 6].map((i) => newCustomer(storeId, `many-${i}`)),
      );
      const results = await Promise.allSettled(
        customers.map((c) => orders.placeOrder(storeId, placeInput(c, scarce))),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
      expect(await stockOf(scarce)).toBe(0);
    });

    it('order numbers are sequential per store, even when concurrent', async () => {
      const mine = await mkStore('Numbering Store');
      const product = await addProduct(mine, {
        sku: 'N-1',
        name: 'Numbered',
        embedAs: 'numbered',
        stock: 20,
      });
      const cs = await Promise.all(
        [1, 2, 3, 4].map((i) => newCustomer(mine, `num-${i}`)),
      );
      const placed = await Promise.all(
        cs.map((c) => orders.placeOrder(mine, placeInput(c, product))),
      );
      expect(placed.map((p) => p.order.orderNumber).sort()).toEqual([
        1, 2, 3, 4,
      ]);
      const next = await orders.placeOrder(mine, placeInput(cs[0], product));
      expect(next.order.orderNumber).toBe(5);

      // Another store starts at 1 again.
      const rivalProduct = await addProduct(otherStoreId, {
        sku: 'N-2',
        name: 'Rival Numbered',
        embedAs: 'rival numbered',
      });
      const rc = await newCustomer(otherStoreId, 'num-rival');
      const rival = await orders.placeOrder(
        otherStoreId,
        placeInput(rc, rivalProduct),
      );
      expect(rival.order.orderNumber).toBe(1);
    });
  });

  describe('merchant orders API', () => {
    let apiStore: string;
    let apiProduct: string;
    let apiCustomer: string;
    const make = async (qty: number, phone = '01912345678') =>
      (
        await orders.placeOrder(apiStore, {
          ...placeInput(apiCustomer, apiProduct, qty),
          phone,
        })
      ).order;

    beforeAll(async () => {
      apiStore = await mkStore('API Store');
      apiProduct = await addProduct(apiStore, {
        sku: 'API-1',
        name: 'API Panjabi',
        embedAs: 'api panjabi',
        stock: 10,
      });
      apiCustomer = await newCustomer(apiStore, 'api-customer');
    });

    it('requires auth and ownership', async () => {
      await http().get(`/api/stores/${apiStore}/orders`).expect(401);
      const other = await signup('intruder-orders@example.com');
      await http()
        .get(`/api/stores/${apiStore}/orders`)
        .set(auth(other))
        .expect(404);
    });

    it('lists with filters, search and pagination', async () => {
      const a = await make(1, '01911111111');
      const b = await make(2, '01822222222');
      await http()
        .patch(`/api/stores/${apiStore}/orders/${b.id}/status`)
        .set(auth())
        .send({ status: 'shipped' })
        .expect(200);

      const all = await http()
        .get(`/api/stores/${apiStore}/orders`)
        .set(auth())
        .expect(200);
      expect(all.body.total).toBe(2);
      expect(all.body.items.map((o: any) => o.order_number)).toEqual([2, 1]);

      const shipped = await http()
        .get(`/api/stores/${apiStore}/orders?status=shipped`)
        .set(auth());
      expect(shipped.body.items.map((o: any) => o.id)).toEqual([b.id]);

      const byPhone = await http()
        .get(`/api/stores/${apiStore}/orders?q=0182222`)
        .set(auth());
      expect(byPhone.body.items.map((o: any) => o.id)).toEqual([b.id]);
      const byNumber = await http()
        .get(`/api/stores/${apiStore}/orders?q=1`)
        .set(auth());
      expect(byNumber.body.items.map((o: any) => o.id)).toEqual([a.id]);

      const today = new Date().toISOString().slice(0, 10);
      const inRange = await http()
        .get(`/api/stores/${apiStore}/orders?from=${today}&to=${today}`)
        .set(auth());
      expect(inRange.body.total).toBe(2);
      const outOfRange = await http()
        .get(`/api/stores/${apiStore}/orders?to=2000-01-01`)
        .set(auth());
      expect(outOfRange.body.total).toBe(0);

      const page = await http()
        .get(`/api/stores/${apiStore}/orders?pageSize=1&page=2`)
        .set(auth());
      expect(page.body).toMatchObject({ total: 2, page: 2, pageSize: 1 });
      expect(page.body.items.map((o: any) => o.order_number)).toEqual([1]);
      await http()
        .get(`/api/stores/${apiStore}/orders?status=bogus`)
        .set(auth())
        .expect(400);
    });

    it('returns an order with items and customer, scoped to the store', async () => {
      const o = await make(1);
      const res = await http()
        .get(`/api/stores/${apiStore}/orders/${o.id}`)
        .set(auth())
        .expect(200);
      expect(res.body).toMatchObject({
        order_number: o.orderNumber,
        status: 'confirmed',
        total_amount: 1200,
        items: [{ product_name: 'API Panjabi', quantity: 1, unit_price: 1200 }],
        customer: { id: apiCustomer },
      });
      // Same order id through another store of the same merchant: not found.
      await http()
        .get(`/api/stores/${storeId}/orders/${o.id}`)
        .set(auth())
        .expect(404);
    });

    it('enforces status transitions', async () => {
      const o = await make(1);
      const patch = (status: string) =>
        http()
          .patch(`/api/stores/${apiStore}/orders/${o.id}/status`)
          .set(auth())
          .send({ status });
      await patch('delivered').expect(409); // confirmed -> delivered is not allowed
      await patch('confirmed').expect(400);
      await patch('shipped').expect(200);
      await patch('shipped').expect(409);
      const res = await patch('delivered').expect(200);
      expect(res.body.status).toBe('delivered');
      await patch('cancelled').expect(409); // delivered is final
    });

    it('cancelling restores stock exactly once', async () => {
      const before = await stockOf(apiProduct);
      const o = await make(3);
      expect(await stockOf(apiProduct)).toBe(before - 3);
      const cancel = () =>
        http()
          .patch(`/api/stores/${apiStore}/orders/${o.id}/status`)
          .set(auth())
          .send({ status: 'cancelled' });
      await cancel().expect(200);
      expect(await stockOf(apiProduct)).toBe(before);
      await cancel().expect(409);
      expect(await stockOf(apiProduct)).toBe(before);

      // A shipped order can be cancelled too.
      const s = await make(2);
      await http()
        .patch(`/api/stores/${apiStore}/orders/${s.id}/status`)
        .set(auth())
        .send({ status: 'shipped' });
      await http()
        .patch(`/api/stores/${apiStore}/orders/${s.id}/status`)
        .set(auth())
        .send({ status: 'cancelled' })
        .expect(200);
      expect(await stockOf(apiProduct)).toBe(before);
    });

    it('double cancel in parallel restores stock once', async () => {
      const before = await stockOf(apiProduct);
      const o = await make(2);
      const results = await Promise.all(
        [1, 2].map(() =>
          http()
            .patch(`/api/stores/${apiStore}/orders/${o.id}/status`)
            .set(auth())
            .send({ status: 'cancelled' }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await stockOf(apiProduct)).toBe(before);
    });
  });
});
