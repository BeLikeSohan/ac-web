import { config } from 'dotenv';
import { resolve } from 'path';
import { runMigrations } from '../src/db/migrate';

/** Runs once per Jest invocation: brings the astro_test database up to the latest schema. */
export default async function globalSetup(): Promise<void> {
  config({ path: resolve(__dirname, '../../.env'), quiet: true });
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set (see .env.example)');
  await runMigrations(url);
}
