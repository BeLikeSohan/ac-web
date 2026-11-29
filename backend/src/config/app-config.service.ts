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

  get frontendUrl(): string {
    return this.config.get('FRONTEND_URL', { infer: true });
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
  get openaiApiKey(): string | undefined {
    return this.config.get('OPENAI_API_KEY', { infer: true }) || undefined;
  }

  get openaiTimeoutMs(): number {
    return this.config.get('OPENAI_TIMEOUT_MS', { infer: true });
  }

  get openaiChatModel(): string {
    return this.config.get('OPENAI_CHAT_MODEL', { infer: true });
  }

  get openaiEmbeddingModel(): string {
    return this.config.get('OPENAI_EMBEDDING_MODEL', { infer: true });
  }

  get openaiEmbeddingDimensions(): number {
    return this.config.get('OPENAI_EMBEDDING_DIMENSIONS', { infer: true });
  }

  /** Whether this process runs the Telegram long-polling loops. */
  get telegramPolling(): boolean {
    return this.config.get('TELEGRAM_POLLING', { infer: true });
  }

  get searchMinSimilarity(): number {
    return this.config.get('SEARCH_MIN_SIMILARITY', { infer: true });
  }

  get s3Endpoint(): string {
    return this.config.get('S3_ENDPOINT', { infer: true });
  }

  /** No trailing slash. */
  get s3PublicUrl(): string {
    const url =
      this.config.get('S3_PUBLIC_URL', { infer: true }) || this.s3Endpoint;
    return url.replace(/\/+$/, '');
  }

  get s3Region(): string {
    return this.config.get('S3_REGION', { infer: true });
  }

  /** Empty string counts as unset. */
  get s3AccessKey(): string | undefined {
    return this.config.get('S3_ACCESS_KEY', { infer: true }) || undefined;
  }

  get s3SecretKey(): string | undefined {
    return this.config.get('S3_SECRET_KEY', { infer: true }) || undefined;
  }

  get s3Bucket(): string {
    return this.config.get('S3_BUCKET', { infer: true });
  }

  get imageMaxBytes(): number {
    return this.config.get('IMAGE_MAX_BYTES', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }
}
