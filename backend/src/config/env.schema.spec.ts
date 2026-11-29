import { validateEnv } from './env.schema';

describe('validateEnv', () => {
  const valid = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/astro',
    TEST_DATABASE_URL: 'postgresql://u:p@localhost:5432/astro_test',
    JWT_SECRET: 'test-secret-at-least-16-chars',
  };

  it('applies defaults and coerces PORT', () => {
    expect(validateEnv({ ...valid, PORT: '4000' })).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
    });
  });

  it('fails fast naming every missing variable', () => {
    expect(() => validateEnv({})).toThrow(
      /DATABASE_URL[\s\S]*TEST_DATABASE_URL[\s\S]*JWT_SECRET/,
    );
  });

  it('rejects a too-short JWT_SECRET', () => {
    expect(() => validateEnv({ ...valid, JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('rejects an invalid NODE_ENV', () => {
    expect(() => validateEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(
      /NODE_ENV/,
    );
  });

  it('defaults SEARCH_MIN_SIMILARITY to 0.55 and rejects values outside 0..1', () => {
    expect(validateEnv(valid).SEARCH_MIN_SIMILARITY).toBe(0.55);
    expect(
      validateEnv({ ...valid, SEARCH_MIN_SIMILARITY: '0.4' })
        .SEARCH_MIN_SIMILARITY,
    ).toBe(0.4);
    expect(() =>
      validateEnv({ ...valid, SEARCH_MIN_SIMILARITY: '1.5' }),
    ).toThrow(/SEARCH_MIN_SIMILARITY/);
  });

  it('defaults FRONTEND_URL and rejects a non-URL', () => {
    expect(validateEnv(valid).FRONTEND_URL).toBe('http://localhost:5173');
    expect(() => validateEnv({ ...valid, FRONTEND_URL: 'nope' })).toThrow(
      /FRONTEND_URL/,
    );
  });

  it('defaults the object-storage settings and validates the bucket name', () => {
    expect(validateEnv(valid)).toMatchObject({
      S3_ENDPOINT: 'http://localhost:9000',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'astro-products',
      IMAGE_MAX_BYTES: 5 * 1024 * 1024,
    });
    expect(() => validateEnv({ ...valid, S3_BUCKET: 'Bad_Bucket' })).toThrow(
      /S3_BUCKET/,
    );
    expect(() => validateEnv({ ...valid, S3_ENDPOINT: 'nope' })).toThrow(
      /S3_ENDPOINT/,
    );
  });
});
