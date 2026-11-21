import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';
import { AppConfigService } from '../config/app-config.service';

export const DB_POOL = Symbol('DB_POOL');

@Global()
@Module({
  providers: [
    {
      provide: DB_POOL,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): Pool => {
        const pool = new Pool({
          connectionString: config.databaseUrl,
          connectionTimeoutMillis: 3000,
        });
        // Idle clients can error (e.g. DB restart); without a listener that crashes the process.
        pool.on('error', () => undefined);
        return pool;
      },
    },
  ],
  exports: [DB_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
