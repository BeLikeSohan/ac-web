import { Pool } from 'pg';
import { runMigrations } from './migrate';
import * as schema from './schema';
import { createTestDb, truncateAll } from '../../test/helpers/db';

describe('database schema (astro_test)', () => {
  const { pool, db } = createTestDb();

  beforeAll(() => truncateAll(pool));
  afterAll(async () => {
    await truncateAll(pool);
    await pool.end();
  });

  async function seedStore() {
    const [m] = await db
      .insert(schema.merchants)
      .values({ name: 'M', email: 'm@test.dev', passwordHash: 'x' })
      .returning();
    const [s] = await db
      .insert(schema.stores)
      .values({ merchantId: m.id, name: 'S', slug: 's' })
      .returning();
    return s;
  }

  it('applies migrations cleanly on an empty database', async () => {
    const scratch = `astro_migrate_${Date.now()}`;
    await pool.query(`CREATE DATABASE ${scratch}`);
    const url = new URL(process.env.TEST_DATABASE_URL as string);
    url.pathname = `/${scratch}`;
    try {
      await runMigrations(url.toString());
      const check = new Pool({ connectionString: url.toString() });
      const { rows } = await check.query(
        "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'",
      );
      await check.end();
      expect(rows[0].n).toBe(9);
    } finally {
      await pool.query(`DROP DATABASE ${scratch} WITH (FORCE)`);
    }
  });

  it('has the vector extension and the HNSW cosine index', async () => {
    const ext = await pool.query(
      "SELECT 1 FROM pg_extension WHERE extname = 'vector'",
    );
    expect(ext.rowCount).toBe(1);

    const idx = await pool.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE tablename = 'products' AND indexname = 'products_embedding_hnsw_idx'",
    );
    expect(idx.rows[0].indexdef).toMatch(
      /USING hnsw \(embedding vector_cosine_ops\)/,
    );
  });

  it('rejects stock_quantity = -1', async () => {
    const store = await seedStore();
    await expect(
      db.insert(schema.products).values({
        storeId: store.id,
        name: 'Bad',
        price: '10.00',
        sku: 'BAD-1',
        stockQuantity: -1,
      }),
    ).rejects.toThrow();
  });

  it('enforces unique (store_id, sku) and lowercase merchant email', async () => {
    const [store] = await db.select().from(schema.stores);
    const row = { storeId: store.id, name: 'P', price: '1.00', sku: 'DUP' };
    await db.insert(schema.products).values(row);
    await expect(db.insert(schema.products).values(row)).rejects.toThrow();
    await expect(
      db
        .insert(schema.merchants)
        .values({ name: 'X', email: 'Upper@Test.dev', passwordHash: 'x' }),
    ).rejects.toThrow();
  });
});
