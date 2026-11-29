import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  // Browser origin allowed by CORS (the React dashboard).
  FRONTEND_URL: z.url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'must be at least 16 characters'),
  // Optional so the app boots (and tests run) without a key; OpenAI calls then fail clearly.
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().min(100).default(8000),
  OPENAI_CHAT_MODEL: z.string().min(1).default('gpt-4.1-mini'),
  OPENAI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-small'),
  OPENAI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).default(768),
  // Cosine similarity (0..1) below which a vector match is dropped. Tune with `npm run search:eval`.
  SEARCH_MIN_SIMILARITY: z.coerce.number().min(0).max(1).default(0.55),
  // S3-compatible object storage (RustFS in docker-compose) for product images.
  S3_ENDPOINT: z.url().default('http://localhost:9000'),
  // Base URL browsers use to load images; defaults to S3_ENDPOINT.
  S3_PUBLIC_URL: z.url().optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  // Optional so the app boots (and tests run) without storage; uploads then fail clearly.
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'must be a valid bucket name')
    .default('astro-products'),
  // Max size of one uploaded product image, in bytes.
  IMAGE_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(5 * 1024 * 1024),
  // Telegram long polling. Set to false on extra instances: only ONE process may poll a bot.
  TELEGRAM_POLLING: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

/** Used as ConfigModule's `validate`: fails fast with a readable list of problems. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(
      `Invalid environment configuration. Check your .env (see .env.example):\n${problems}`,
    );
  }
  return result.data;
}
