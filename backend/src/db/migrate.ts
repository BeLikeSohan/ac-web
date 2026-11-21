import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'path';
import { Pool } from 'pg';

export const MIGRATIONS_FOLDER = resolve(__dirname, 'migrations');

/** Applies pending SQL migrations. Shared by `npm run db:migrate` and Jest's globalSetup. */
export async function runMigrations(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await pool.end();
  }
}
