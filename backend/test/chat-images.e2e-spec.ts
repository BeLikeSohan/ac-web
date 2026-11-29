import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { AppModule } from '../src/app.module';
import { ChatService } from '../src/core/chat.service';
import { StorageService } from '../src/storage/storage.service';
import { createTestDb, truncateAll } from './helpers/db';
import {
  FakeOpenAiService,
  fakeEmbedding,
  turn,
} from './helpers/fake-openai.service';
import { FakeStorageService } from './helpers/fake-storage.service';

/** Bot replies carry photos of the retrieved products they mention, and nothing else. */
describe('Chat replies with product images (e2e)', () => {
  const testDb = createTestDb();
  const openai = new FakeOpenAiService();
  const storage = new FakeStorageService();
  let app: INestApplication;
  let chat: ChatService;
  let token: string;
  let storeId: string;
  let otherStoreId: string;
  let panjabiId: string;
  let sareeId: string;
  let scarfId: string;
  let rivalId: string;

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });

  async function addProduct(
    store: string,
    p: { sku: string; name: string; embedAs: string; imageUrl?: string },
  ) {
    const { rows } = await testDb.pool.query<{ id: string }>(
      `INSERT INTO products (store_id, name, price, sku, stock_quantity, image_url, embedding)
       VALUES ($1, $2, 1500, $3, 5, $4, $5::vector) RETURNING id`,
      [
        store,
        p.name,
        p.sku,
        p.imageUrl ?? null,
        `[${fakeEmbedding(p.embedAs).join(',')}]`,
      ],
    );
    return rows[0].id;
  }

  async function addImage(store: string, productId: string, position: number) {
    const key = `${store}/${productId}/img-${position}.jpg`;
    await testDb.pool.query(
      `INSERT INTO product_images (store_id, product_id, object_key, content_type, size_bytes, position)
       VALUES ($1, $2, $3, 'image/jpeg', 100, $4)`,
      [store, productId, key, position],
    );
    return key;
  }

  const send = (sessionId: string, text: string) =>
    chat.handleIncomingMessage({
      storeId,
      channel: 'playground',
      channelUserId: sessionId,
      text,
      receivedAt: new Date(),
    });

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue(openai)
      .overrideProvider(StorageService)
      .useValue(storage)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    chat = app.get(ChatService);

    token = (
      await http()
        .post('/api/auth/signup')
        .send({
          name: 'M',
          email: 'chatimg@example.com',
          password: 'correct-horse',
        })
        .expect(201)
    ).body.token as string;
    const mkStore = async (name: string) =>
      (await http().post('/api/stores').set(auth()).send({ name }).expect(201))
        .body.id as string;
    storeId = await mkStore('Photo Threads');
    otherStoreId = await mkStore('Rival Photos');

    panjabiId = await addProduct(storeId, {
      sku: 'PJ-1',
      name: 'Blue Panjabi',
      embedAs: 'blue panjabi',
    });
    sareeId = await addProduct(storeId, {
      sku: 'SR-1',
      name: 'Jamdani Saree',
      embedAs: 'jamdani saree',
      imageUrl: 'https://cdn.example.com/saree.jpg',
    });
    scarfId = await addProduct(storeId, {
      sku: 'SC-1',
      name: 'Silk Scarf',
      embedAs: 'silk scarf',
    });
    rivalId = await addProduct(otherStoreId, {
      sku: 'RV-1',
      name: 'Rival Kurta',
      embedAs: 'blue panjabi',
    });
    // Position 1 is added first on purpose: the primary image is the lowest position.
    await addImage(storeId, panjabiId, 1);
    await addImage(storeId, panjabiId, 0);
    await addImage(storeId, scarfId, 0);
    await addImage(otherStoreId, rivalId, 0);
  });

  beforeEach(() => openai.reset());

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('attaches the primary image of a retrieved product the model referenced', async () => {
    openai.jsonQueue = [
      {
        ...turn('Yes, we have it for 1500 BDT!', 'browse'),
        productIds: [panjabiId],
      },
    ];
    const reply = await send('img-1', 'blue panjabi');
    const key = `${storeId}/${panjabiId}/img-0.jpg`;
    expect(reply.images).toEqual([
      {
        productId: panjabiId,
        productName: 'Blue Panjabi',
        url: storage.publicUrl(key),
        storageKey: key,
      },
    ]);
    // The other store's product matched the query too but never reaches the reply.
    expect(JSON.stringify(reply)).not.toContain(rivalId);
  });

  it('also picks up products named in the reply text, and falls back to image_url', async () => {
    openai.setReply('We have Jamdani Saree in stock.');
    const reply = await send('img-2', 'jamdani saree');
    expect(reply.images).toEqual([
      {
        productId: sareeId,
        productName: 'Jamdani Saree',
        url: 'https://cdn.example.com/saree.jpg',
      },
    ]);
  });

  it('ignores ids that were not retrieved for this message (other stores, made up)', async () => {
    openai.jsonQueue = [
      {
        ...turn('Here you go', 'browse'),
        // The rival product and a scarf that was not retrieved for "blue panjabi".
        productIds: [rivalId, scarfId, '00000000-0000-0000-0000-000000000000'],
      },
    ];
    const reply = await send('img-3', 'blue panjabi');
    expect(reply.images).toEqual([]);
  });

  it('sends no images when the reply mentions no product', async () => {
    openai.setReply('Hello! How can I help?');
    const reply = await send('img-4', 'blue panjabi');
    expect(reply.images).toEqual([]);
  });

  it('sends no images while collecting order details', async () => {
    openai.jsonQueue = [
      {
        ...turn('Blue Panjabi, got it. Your name?', 'provide_details'),
        productIds: [panjabiId],
      },
    ];
    const reply = await send('img-5', 'blue panjabi');
    expect(reply.images).toEqual([]);
  });

  it('returns images from the playground endpoint and keeps them in history', async () => {
    openai.jsonQueue = [
      { ...turn('Blue Panjabi is here.', 'browse'), productIds: [panjabiId] },
    ];
    const res = await http()
      .post(`/api/stores/${storeId}/playground/chat`)
      .set(auth())
      .send({ sessionId: 'img-pg', text: 'blue panjabi' })
      .expect(200);
    const url = storage.publicUrl(`${storeId}/${panjabiId}/img-0.jpg`);
    expect(res.body.images).toEqual([
      { product_id: panjabiId, product_name: 'Blue Panjabi', url },
    ]);
    // Object keys stay server-side.
    expect(JSON.stringify(res.body)).not.toContain('storageKey');

    const history = await http()
      .get(`/api/stores/${storeId}/playground/img-pg/history`)
      .set(auth())
      .expect(200);
    const assistant = (
      history.body.messages as {
        role: string;
        metadata: { images?: unknown } | null;
      }[]
    ).find((m) => m.role === 'assistant');
    expect(assistant?.metadata?.images).toEqual([
      { productId: panjabiId, productName: 'Blue Panjabi', url },
    ]);
  });
});
