import { config } from 'dotenv';
import { resolve } from 'path';

// Make the repo-root .env visible to specs (process.env wins over files, so CI can override).
config({ path: resolve(__dirname, '../../.env'), quiet: true });

// e2e specs always run against the separate test database. This must happen before
// AppModule is imported, because ConfigModule validates env at import time.
if (!process.env.TEST_DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL is not set (see .env.example)');
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

// Tests never need a real secret; keeps CI working without one in .env.
process.env.JWT_SECRET ??= 'test-only-jwt-secret-not-for-prod';

// Tests must never reach the real OpenAI API, even if the dev .env has a key.
process.env.OPENAI_API_KEY = '';

// Tests must never long-poll the real Telegram API.
process.env.TELEGRAM_POLLING = 'false';
