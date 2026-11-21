import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DB_POOL } from '../src/db/db.module';

async function createApp(
  override?: (b: ReturnType<typeof Test.createTestingModule>) => void,
): Promise<INestApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  override?.(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['health'] });
  await app.init();
  return app;
}

describe('Health (e2e)', () => {
  const originalDbUrl = process.env.DATABASE_URL;
  let app: INestApplication;

  beforeAll(async () => {
    // Run against the separate test database.
    const testUrl = process.env.TEST_DATABASE_URL;
    if (!testUrl)
      throw new Error('TEST_DATABASE_URL is not set (see .env.example)');
    process.env.DATABASE_URL = testUrl;
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
    process.env.DATABASE_URL = originalDbUrl;
  });

  it('GET /health -> 200 with db ok and pgvector installed', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'ok', pgvector: true });
  });

  it('is not served under the /api prefix', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('unknown route -> JSON { error: { code, message } }', async () => {
    const res = await request(app.getHttpServer()).get('/api/nope').expect(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String) },
    });
  });
});

describe('Health when the DB is unreachable (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp((b) =>
      b.overrideProvider(DB_POOL).useValue({
        query: () => Promise.reject(new Error('connection refused')),
        end: () => Promise.resolve(),
      }),
    );
  });

  afterAll(() => app.close());

  it('GET /health -> 503 with db "down"', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(503);
    expect(res.body).toMatchObject({ db: 'down', pgvector: false });
  });
});
