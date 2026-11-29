import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { AppConfigService } from '../config/app-config.service';

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The only code that talks to the S3-compatible object store (RustFS). Swapped for a
 * fake in tests via overrideProvider(StorageService).
 */
@Injectable()
export class StorageService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StorageService.name);
  private client?: S3Client;
  private bucketReady?: Promise<void>;

  constructor(private readonly config: AppConfigService) {}

  /** Creates the bucket in the background; a storage outage must not stop the API booting. */
  onApplicationBootstrap(): void {
    if (this.config.nodeEnv === 'test' || !this.isConfigured()) return;
    this.ensureBucket().catch((err) =>
      this.logger.warn(
        `Could not prepare bucket "${this.config.s3Bucket}" (retried on first upload): ${errMessage(err)}`,
      ),
    );
  }

  isConfigured(): boolean {
    return Boolean(this.config.s3AccessKey && this.config.s3SecretKey);
  }

  /** Public URL of an object (the bucket allows anonymous reads of objects). */
  publicUrl(key: string): string {
    const path = key.split('/').map(encodeURIComponent).join('/');
    return `${this.config.s3PublicUrl}/${this.config.s3Bucket}/${path}`;
  }

  async putObject(
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.ensureBucket();
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.config.s3Bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async getObject(key: string): Promise<{ body: Buffer; contentType: string }> {
    const res = await this.s3().send(
      new GetObjectCommand({ Bucket: this.config.s3Bucket, Key: key }),
    );
    if (!res.Body) throw new Error(`Empty object: ${key}`);
    const bytes = await res.Body.transformToByteArray();
    return {
      body: Buffer.from(bytes),
      contentType: res.ContentType ?? 'application/octet-stream',
    };
  }

  /** Best effort: callers log and move on if this fails. */
  async deleteObjects(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.s3().send(
      new DeleteObjectsCommand({
        Bucket: this.config.s3Bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
  }

  /** Creates the bucket if missing and makes its objects publicly readable. Runs once. */
  ensureBucket(): Promise<void> {
    this.bucketReady ??= this.createBucketIfMissing().catch((err) => {
      this.bucketReady = undefined; // allow a retry next time
      throw err;
    });
    return this.bucketReady;
  }

  private async createBucketIfMissing(): Promise<void> {
    const Bucket = this.config.s3Bucket;
    const s3 = this.s3();
    try {
      await s3.send(new HeadBucketCommand({ Bucket }));
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        .$metadata?.httpStatusCode;
      if (status !== 404) throw err;
      await s3.send(new CreateBucketCommand({ Bucket }));
      this.logger.log(`Created bucket "${Bucket}"`);
    }
    // Product photos are public catalog content: browsers and Telegram load them by URL.
    await s3.send(
      new PutBucketPolicyCommand({
        Bucket,
        Policy: JSON.stringify({
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: { AWS: ['*'] },
              Action: ['s3:GetObject'],
              Resource: [`arn:aws:s3:::${Bucket}/*`],
            },
          ],
        }),
      }),
    );
  }

  private s3(): S3Client {
    const accessKeyId = this.config.s3AccessKey;
    const secretAccessKey = this.config.s3SecretKey;
    if (!accessKeyId || !secretAccessKey) {
      throw new ServiceUnavailableException(
        'Image storage is not configured (set S3_ACCESS_KEY and S3_SECRET_KEY)',
      );
    }
    this.client ??= new S3Client({
      endpoint: this.config.s3Endpoint,
      region: this.config.s3Region,
      credentials: { accessKeyId, secretAccessKey },
      // RustFS (like MinIO) serves buckets as path segments, not subdomains.
      forcePathStyle: true,
      maxAttempts: 3,
      requestHandler: { requestTimeout: REQUEST_TIMEOUT_MS },
    });
    return this.client;
  }
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
