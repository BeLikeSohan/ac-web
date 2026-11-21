import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { DB_POOL } from '../../db/db.module';

export interface HealthStatus {
  status: 'ok' | 'error';
  db: 'ok' | 'down';
  pgvector: boolean;
}

@Injectable()
export class HealthService {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  async check(): Promise<HealthStatus> {
    try {
      await this.pool.query('SELECT 1');
      const ext = await this.pool.query(
        "SELECT 1 FROM pg_extension WHERE extname = 'vector'",
      );
      return { status: 'ok', db: 'ok', pgvector: (ext.rowCount ?? 0) > 0 };
    } catch {
      return { status: 'error', db: 'down', pgvector: false };
    }
  }
}
