import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { createTestDb, truncateAll } from './helpers/db';

describe('Auth (e2e) - TC-01', () => {
  const testDb = createTestDb();
  let app: INestApplication;
  let jwt: JwtService;

  const creds = {
    name: 'Rina Akter',
    email: 'rina@example.com',
    password: 'correct-horse',
  };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    await truncateAll(testDb.pool);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health'] });
    await app.init();
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(testDb.pool);
    await testDb.pool.end();
  });

  describe('POST /api/auth/signup', () => {
    it('creates a merchant -> 201 { token, merchant } with no password hash', async () => {
      const res = await http().post('/api/auth/signup').send(creds).expect(201);

      expect(res.body).toEqual({
        token: expect.any(String),
        merchant: {
          id: expect.any(String),
          name: creds.name,
          email: creds.email,
        },
      });
      expect(JSON.stringify(res.body)).not.toMatch(/hash|password/i);

      // Stored as a bcrypt hash, not plaintext.
      const { rows } = await testDb.pool.query(
        'SELECT password_hash FROM merchants WHERE email = $1',
        [creds.email],
      );
      expect(rows[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
    });

    it('duplicate email (any casing) -> 409', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ ...creds, email: 'RINA@Example.com' })
        .expect(409);
      expect(res.body.error.code).toBe('CONFLICT');
    });

    it('invalid body -> 400 with zod issue details', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ name: '', email: 'not-an-email', password: 'short' })
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
      const paths = res.body.error.details.map(
        (i: { path: string[] }) => i.path[0],
      );
      expect(paths).toEqual(
        expect.arrayContaining(['name', 'email', 'password']),
      );
    });
  });

  describe('POST /api/auth/login', () => {
    it('correct credentials -> 200 { token, merchant }', async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: creds.email, password: creds.password })
        .expect(200);

      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.merchant).toMatchObject({
        name: creds.name,
        email: creds.email,
      });
      expect(JSON.stringify(res.body)).not.toMatch(/hash/i);
    });

    it('wrong password -> 401 generic message', async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: creds.email, password: 'wrong-password' })
        .expect(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });

    it('unknown email -> same 401 as a wrong password', async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: 'ghost@example.com', password: 'whatever-1' })
        .expect(401);
      expect(res.body.error.message).toBe('Invalid email or password');
    });
  });

  describe('GET /api/auth/me', () => {
    let token: string;
    let merchantId: string;

    beforeAll(async () => {
      const res = await http()
        .post('/api/auth/login')
        .send({ email: creds.email, password: creds.password });
      token = res.body.token;
      merchantId = res.body.merchant.id;
    });

    it('valid token -> 200 current merchant', async () => {
      const res = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(res.body).toEqual({
        id: merchantId,
        name: creds.name,
        email: creds.email,
      });
    });

    it('missing token -> 401', async () => {
      await http().get('/api/auth/me').expect(401);
    });

    it('garbage token -> 401', async () => {
      await http()
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not.a.jwt')
        .expect(401);
    });

    it('non-Bearer scheme -> 401', async () => {
      await http()
        .get('/api/auth/me')
        .set('Authorization', `Basic ${token}`)
        .expect(401);
    });

    it('expired token -> 401', async () => {
      const expired = await jwt.signAsync(
        { sub: merchantId },
        { expiresIn: '-10s' },
      );
      await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expired}`)
        .expect(401);
    });

    it('token signed with another secret -> 401', async () => {
      const forged = await jwt.signAsync(
        { sub: merchantId },
        { secret: 'some-other-secret-entirely' },
      );
      await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${forged}`)
        .expect(401);
    });

    it('valid token for a merchant that no longer exists -> 401', async () => {
      const ghost = await jwt.signAsync({
        sub: '00000000-0000-4000-8000-000000000000',
      });
      await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${ghost}`)
        .expect(401);
    });
  });

  describe('public routes', () => {
    it('GET /health is reachable without a token', async () => {
      await http().get('/health').expect(200);
    });
  });
});
