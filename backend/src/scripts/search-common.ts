import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { AppModule } from '../app.module';
import { Database, DRIZZLE } from '../db/db.module';
import { DEMO_STORE_SLUG } from '../db/seed';
import { stores } from '../db/schema';

export interface ScriptArgs {
  /** Plain arguments (not --flags). */
  positional: string[];
  flags: Record<string, string>;
}

/** Parses `--name=value` and bare `--name` flags; everything else is positional. */
export function parseArgs(argv: string[]): ScriptArgs {
  const out: ScriptArgs = { positional: [], flags: {} };
  for (const a of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/s.exec(a);
    if (m) out.flags[m[1]] = m[2] ?? 'true';
    else out.positional.push(a);
  }
  return out;
}

export function numberFlag(
  flags: Record<string, string>,
  name: string,
): number | undefined {
  if (flags[name] === undefined) return undefined;
  const n = Number(flags[name]);
  if (!Number.isFinite(n)) throw new Error(`--${name} must be a number`);
  return n;
}

/** Boots Nest without HTTP and resolves the store (default: the seed store). */
export async function bootstrap(slug = DEMO_STORE_SLUG): Promise<{
  app: INestApplicationContext;
  storeId: string;
}> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  const db = app.get<Database>(DRIZZLE);
  const [store] = await db
    .select({ id: stores.id })
    .from(stores)
    .where(eq(stores.slug, slug));
  if (!store) {
    await app.close();
    throw new Error(
      `Store "${slug}" not found. Run npm run db:seed (and embeddings:backfill) first.`,
    );
  }
  return { app, storeId: store.id };
}
