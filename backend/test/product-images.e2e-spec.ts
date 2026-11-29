import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { OpenAiService } from '../src/ai/openai.service';
import { AppModule } from '../src/app.module';
import { StorageService } from '../src/storage/storage.service';
import { createTestDb, truncateAll } from './helpers/db';
import { FakeOpenAiService } from './helpers/fake-openai.service';
import {
  FakeStorageService,
  GIF_BYTES,
  JPEG_BYTES,
  PNG_BYTES,
  WEBP_BYTES,
} from './helpers/fake-storage.service';

interface ImageView {
  id: string;
  url: string;
  content_type: string;
}

describe('Product images (e2e)', () => {
  const testDb = createTestDb();
  const storage = new FakeStorageService();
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
  let skuSeq = 0;
  const createProduct = async (storeId?: string, token?: string) =>
    (
      await http()
        .post(base(storeId ?? storeA))
        .set(auth(token ?? tokenA))
        .send({ name: 'Cotton Panjabi', price: 1500, sku: `PJ-${++skuSeq}` })
        .expect(201)
    ).body.id as string;
  const upload = (
    productId: string,
    files: { bytes: Buffer; name: string; type?: string }[],
    storeId?: string,
    token?: string,
  ) => {
    const req = http()
      .post(`${base(storeId ?? storeA)}/${productId}/images`)
      .set(auth(token ?? tokenA));
    for (const f of files) {
      req.attach('images', f.bytes, {
        filename: f.name,
        contentType: f.type ?? 'image/png',
      });
    }
    return req;
  };
  const png = (name = 'a.png') => ({ bytes: PNG_BYTES, name });
  const imageRows = async (productId: string) =>
    (
      await testDb.pool.query<{
        id: string;
        store_id: string;
        object_key: string;
      }>(
        'SELECT id, store_id, object_key FROM product_images WHERE product_id = $1 ORDER BY position',
        [productId],
      )
    ).rows;

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OpenAiService)
      .useValue(new FakeOpenAiService())
      .overrideProvider(StorageService)
      .useValue(storage)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    tokenA = await signup('img-a@example.com');
    tokenB = await signup('img-b@example.com');
    storeA = await makeStore(tokenA, 'Image Store A');
    storeB = await makeStore(tokenB, 'Image Store B');
  });

  beforeEach(() => storage.reset());

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  it('uploads several images under storeId/productId/ and returns them on the product', async () => {
    const productId = await createProduct();
    const res = await upload(productId, [
      png('front.png'),
      { bytes: JPEG_BYTES, name: 'back.jpg', type: 'image/jpeg' },
      { bytes: WEBP_BYTES, name: 'side.webp', type: 'image/webp' },
    ]).expect(201);

    const images = res.body.images as ImageView[];
    expect(images.map((i) => i.content_type)).toEqual([
      'image/png',
      'image/jpeg',
      'image/webp',
    ]);
    const rows = await imageRows(productId);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.store_id).toBe(storeA);
      expect(r.object_key).toMatch(
        new RegExp(`^${storeA}/${productId}/[0-9a-f-]{36}\\.(png|jpg|webp)$`),
      );
      expect(storage.objects.has(r.object_key)).toBe(true);
    }
    // The first image becomes the primary image_url.
    expect(res.body.image_url).toBe(storage.publicUrl(rows[0].object_key));
    expect(images[0].url).toBe(res.body.image_url);

    // Visible on GET and in the list too.
    const got = await http()
      .get(`${base(storeA)}/${productId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(got.body.images).toHaveLength(3);
    const list = await http().get(base(storeA)).set(auth(tokenA)).expect(200);
    const item = (
      list.body.items as { id: string; images: ImageView[] }[]
    ).find((p) => p.id === productId);
    expect(item?.images).toHaveLength(3);
  });

  it('checks the real type from the bytes, not the declared content type', async () => {
    const productId = await createProduct();
    const res = await upload(productId, [
      png('ok.png'),
      { bytes: GIF_BYTES, name: 'fake.png', type: 'image/png' },
    ]).expect(415);
    expect(res.body.error.message).toMatch(/JPEG, PNG or WebP/);
    // All-or-nothing: the valid file was not stored either.
    expect(storage.objects.size).toBe(0);
    expect(await imageRows(productId)).toHaveLength(0);
  });

  it('rejects files over IMAGE_MAX_BYTES with 413', async () => {
    const productId = await createProduct();
    const big = Buffer.concat([PNG_BYTES, Buffer.alloc(5 * 1024 * 1024)]);
    await upload(productId, [{ bytes: big, name: 'big.png' }]).expect(413);
    expect(storage.objects.size).toBe(0);
  });

  it('requires at least one file and caps images per product', async () => {
    const productId = await createProduct();
    await http()
      .post(`${base(storeA)}/${productId}/images`)
      .set(auth(tokenA))
      .expect(400);

    const five = Array.from({ length: 5 }, (_, i) => png(`${i}.png`));
    await upload(productId, five).expect(201);
    const res = await upload(productId, five).expect(400);
    expect(res.body.error.message).toMatch(/at most 8 images/);
    expect(await imageRows(productId)).toHaveLength(5);
  });

  it('requires authentication', async () => {
    const productId = await createProduct();
    await http()
      .post(`${base(storeA)}/${productId}/images`)
      .attach('images', PNG_BYTES, 'a.png')
      .expect(401);
  });

  it("never touches another merchant's store or product", async () => {
    const productA = await createProduct();
    // Merchant B uploading to store A (the guard hides other merchants' stores as 404).
    await upload(productA, [png()], storeA, tokenB).expect(404);
    // Merchant B uploading to their own store, but with store A's product id.
    await upload(productA, [png()], storeB, tokenB).expect(404);
    expect(storage.objects.size).toBe(0);

    // Merchant B can't delete store A's image through their own store either.
    await upload(productA, [png()]).expect(201);
    const productB = await createProduct(storeB, tokenB);
    const [{ id: imageId }] = await imageRows(productA);
    await http()
      .delete(`${base(storeB)}/${productB}/images/${imageId}`)
      .set(auth(tokenB))
      .expect(404);
    await http()
      .delete(`${base(storeA)}/${productA}/images/${imageId}`)
      .set(auth(tokenB))
      .expect(404);
    expect(await imageRows(productA)).toHaveLength(1);
  });

  it('removes an image from storage and moves image_url to the next one', async () => {
    const productId = await createProduct();
    const up = await upload(productId, [
      png(),
      { bytes: JPEG_BYTES, name: 'b.jpg', type: 'image/jpeg' },
    ]).expect(201);
    const [first, second] = up.body.images as ImageView[];

    const res = await http()
      .delete(`${base(storeA)}/${productId}/images/${first.id}`)
      .set(auth(tokenA))
      .expect(200);
    expect((res.body.images as ImageView[]).map((i) => i.id)).toEqual([
      second.id,
    ]);
    expect(res.body.image_url).toBe(second.url);
    expect(storage.deleted).toHaveLength(1);

    const last = await http()
      .delete(`${base(storeA)}/${productId}/images/${second.id}`)
      .set(auth(tokenA))
      .expect(200);
    expect(last.body.images).toEqual([]);
    expect(last.body.image_url).toBeNull();
    expect(storage.objects.size).toBe(0);
  });

  it('leaves a merchant-entered image_url alone when no uploads exist', async () => {
    const res = await http()
      .post(base(storeA))
      .set(auth(tokenA))
      .send({
        name: 'Saree',
        price: 900,
        sku: 'EXT-1',
        image_url: 'https://cdn.example.com/saree.jpg',
      })
      .expect(201);
    const productId = res.body.id as string;
    expect(res.body.images).toEqual([]);

    // An upload takes over as the primary image ...
    const up = await upload(productId, [png()]).expect(201);
    expect(up.body.image_url).toBe((up.body.images as ImageView[])[0].url);

    // ... and the merchant can still set an external URL by hand afterwards; removing a
    // later upload does not clear a URL that isn't one of ours.
    await http()
      .delete(`${base(storeA)}/${productId}/images/${up.body.images[0].id}`)
      .set(auth(tokenA))
      .expect(200);
    await http()
      .patch(`${base(storeA)}/${productId}`)
      .set(auth(tokenA))
      .send({ image_url: 'https://cdn.example.com/saree2.jpg' })
      .expect(200);
    const [row] = (
      await testDb.pool.query<{ image_url: string }>(
        'SELECT image_url FROM products WHERE id = $1',
        [productId],
      )
    ).rows;
    expect(row.image_url).toBe('https://cdn.example.com/saree2.jpg');
  });

  it('deletes stored objects when an unordered product is deleted', async () => {
    const productId = await createProduct();
    await upload(productId, [png('a.png'), png('b.png')]).expect(201);
    expect(storage.objects.size).toBe(2);
    await http()
      .delete(`${base(storeA)}/${productId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(storage.objects.size).toBe(0);
    expect(await imageRows(productId)).toHaveLength(0);
  });

  it('saves nothing in the DB when storage fails', async () => {
    const productId = await createProduct();
    storage.putError = new Error('storage down');
    await upload(productId, [png()]).expect(503);
    expect(await imageRows(productId)).toHaveLength(0);
  });
});
