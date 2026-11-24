import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from './env.schema';

/** Typed access to validated environment values. */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get nodeEnv(): Env['NODE_ENV'] {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get port(): number {
    return this.config.get('PORT', { infer: true });
  }

  get databaseUrl(): string {
    return this.config.get('DATABASE_URL', { infer: true });
  }

  get testDatabaseUrl(): string {
    return this.config.get('TEST_DATABASE_URL', { infer: true });
  }

  get jwtSecret(): string {
    return this.config.get('JWT_SECRET', { infer: true });
  }

  /** Empty string counts as unset. */
  get geminiApiKey(): string | undefined {
    return this.config.get('GEMINI_API_KEY', { infer: true }) || undefined;
  }

  get geminiTimeoutMs(): number {
    return this.config.get('GEMINI_TIMEOUT_MS', { infer: true });
  }

  get geminiChatModel(): string {
    return this.config.get('GEMINI_CHAT_MODEL', { infer: true });
  }

  get geminiEmbeddingModel(): string {
    return this.config.get('GEMINI_EMBEDDING_MODEL', { infer: true });
  }

  get geminiEmbeddingDimensions(): number {
    return this.config.get('GEMINI_EMBEDDING_DIMENSIONS', { infer: true });
  }

  get searchMinSimilarity(): number {
    return this.config.get('SEARCH_MIN_SIMILARITY', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }
}
