import { config } from 'dotenv';
import { resolve } from 'path';
import { Pool } from 'pg';
import { runMigrations } from './migrate';
import { seed } from './seed';

config({ path: resolve(__dirname, '../../../.env'), quiet: true });

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (see .env.example)');
  return url;
}

/** Dev only: wipes everything (public + drizzle bookkeeping schema); the migration recreates the extension. */
async function dropAll(url: string): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:reset is disabled when NODE_ENV=production');
  }
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA public CASCADE');
    await pool.query('CREATE SCHEMA public');
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const url = databaseUrl();
  switch (command) {
    case 'migrate':
      await runMigrations(url);
      console.log('Migrations applied.');
      break;
    case 'seed':
      await seed(url);
      break;
    case 'reset':
      await dropAll(url);
      await runMigrations(url);
      await seed(url);
      break;
    default:
      throw new Error(`Unknown command "${command}" (migrate | seed | reset)`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
