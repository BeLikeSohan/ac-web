import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16, 'must be at least 16 characters'),
  // Optional so the app boots (and tests run) without a key; Gemini calls then fail clearly.
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(100).default(8000),
  GEMINI_CHAT_MODEL: z.string().min(1).default('gemini-3.1-flash-lite'),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
  GEMINI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).default(768),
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
