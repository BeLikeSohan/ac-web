import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AppConfigService } from '../../config/app-config.service';
import { Database, DRIZZLE } from '../../db/db.module';
import { ProductImage, productImages, products } from '../../db/schema';
import { StorageService } from '../../storage/storage.service';

/** Most images one product can have. */
export const MAX_IMAGES_PER_PRODUCT = 8;

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';
const EXTENSIONS: Record<ImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * The real type, read from the file's first bytes. The client's Content-Type and file
 * name are not trusted. Returns null for anything that isn't jpeg/png/webp.
 */
export function detectImageType(buf: Buffer): ImageType | null {
  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export interface ProductImageView {
  id: string;
  url: string;
  content_type: string;
  size_bytes: number;
  position: number;
}

export interface UploadedImage {
  buffer: Buffer;
  size: number;
}

@Injectable()
export class ProductImagesService {
  private readonly logger = new Logger(ProductImagesService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly config: AppConfigService,
  ) {}

  toView(row: ProductImage): ProductImageView {
    return {
      id: row.id,
      url: this.storage.publicUrl(row.objectKey),
      content_type: row.contentType,
      size_bytes: row.sizeBytes,
      position: row.position,
    };
  }

  /** Images of the given products (of this store), primary first, keyed by product id. */
  async listByProduct(
    storeId: string,
    productIds: string[],
  ): Promise<Map<string, ProductImage[]>> {
    const out = new Map<string, ProductImage[]>();
    if (productIds.length === 0) return out;
    const rows = await this.db
      .select()
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          inArray(productImages.productId, productIds),
        ),
      )
      .orderBy(asc(productImages.position), asc(productImages.createdAt));
    for (const r of rows) {
      const list = out.get(r.productId) ?? [];
      list.push(r);
      out.set(r.productId, list);
    }
    return out;
  }

  async viewsByProduct(
    storeId: string,
    productIds: string[],
  ): Promise<Map<string, ProductImageView[]>> {
    const rows = await this.listByProduct(storeId, productIds);
    return new Map(
      [...rows].map(([id, list]) => [id, list.map((r) => this.toView(r))]),
    );
  }

  /** Validates every file first, then stores them all; nothing is saved if one is invalid. */
  async upload(
    storeId: string,
    productId: string,
    files: UploadedImage[],
  ): Promise<void> {
    if (files.length === 0) {
      throw new BadRequestException(
        'Attach at least one image in the "images" field',
      );
    }
    const maxBytes = this.config.imageMaxBytes;
    const checked = files.map((f, i) => {
      if (f.size > maxBytes || f.buffer.length > maxBytes) {
        throw new PayloadTooLargeException(
          `Image ${i + 1} is larger than ${Math.floor(maxBytes / 1024 / 1024)} MB`,
        );
      }
      const type = detectImageType(f.buffer);
      if (!type) {
        throw new UnsupportedMediaTypeException(
          `Image ${i + 1} must be a JPEG, PNG or WebP image`,
        );
      }
      return { buffer: f.buffer, type };
    });

    await this.assertProduct(storeId, productId);
    const [{ count, maxPos }] = await this.db
      .select({
        count: sql<number>`count(*)::int`,
        maxPos: sql<number>`coalesce(max(${productImages.position}), -1)::int`,
      })
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.productId, productId),
        ),
      );
    if (count + checked.length > MAX_IMAGES_PER_PRODUCT) {
      throw new BadRequestException(
        `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images (it has ${count})`,
      );
    }

    const values = checked.map((c, i) => ({
      storeId,
      productId,
      objectKey: `${storeId}/${productId}/${randomUUID()}.${EXTENSIONS[c.type]}`,
      contentType: c.type,
      sizeBytes: c.buffer.length,
      position: maxPos + 1 + i,
    }));
    // Objects first, rows second; on any failure the stored objects are removed again,
    // so no row ever points at a missing object.
    const stored: string[] = [];
    try {
      for (const [i, v] of values.entries()) {
        await this.storage.putObject(
          v.objectKey,
          checked[i].buffer,
          v.contentType,
        );
        stored.push(v.objectKey);
      }
    } catch (err) {
      await this.deleteObjectsQuietly(stored);
      if (err instanceof HttpException) throw err;
      this.logger.error(
        `Image upload failed (store=${storeId}, product=${productId}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      throw new ServiceUnavailableException(
        'Image storage is unavailable. Please try again.',
      );
    }
    try {
      await this.db.insert(productImages).values(values);
    } catch (err) {
      await this.deleteObjectsQuietly(stored);
      throw err;
    }
    await this.syncPrimary(storeId, productId);
  }

  async remove(
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<void> {
    const [row] = await this.db
      .delete(productImages)
      .where(
        and(
          eq(productImages.id, imageId),
          eq(productImages.productId, productId),
          eq(productImages.storeId, storeId),
        ),
      )
      .returning({ objectKey: productImages.objectKey });
    if (!row) throw new NotFoundException('Image not found');
    await this.deleteObjectsQuietly([row.objectKey]);
    await this.syncPrimary(storeId, productId);
  }

  /** Object keys of a product's images; read before a hard delete cascades the rows. */
  async objectKeys(storeId: string, productId: string): Promise<string[]> {
    const rows = await this.listByProduct(storeId, [productId]);
    return (rows.get(productId) ?? []).map((r) => r.objectKey);
  }

  async deleteObjectsQuietly(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.storage.deleteObjects(keys);
    } catch (err) {
      this.logger.warn(
        `Could not delete ${keys.length} stored image(s): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * products.image_url mirrors the primary uploaded image. When the last upload is
   * removed it is cleared, unless it holds a URL the merchant typed in themselves.
   */
  private async syncPrimary(storeId: string, productId: string): Promise<void> {
    const rows = await this.listByProduct(storeId, [productId]);
    const first = rows.get(productId)?.[0];
    const where = and(
      eq(products.id, productId),
      eq(products.storeId, storeId),
    );
    if (first) {
      await this.db
        .update(products)
        .set({
          imageUrl: this.storage.publicUrl(first.objectKey),
          updatedAt: new Date(),
        })
        .where(where);
      return;
    }
    const ownPrefix = `${this.storage.publicUrl(`${storeId}/${productId}/`)}%`;
    await this.db
      .update(products)
      .set({ imageUrl: null, updatedAt: new Date() })
      .where(and(where, sql`${products.imageUrl} like ${ownPrefix}`));
  }

  private async assertProduct(
    storeId: string,
    productId: string,
  ): Promise<void> {
    const [row] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, storeId)))
      .limit(1);
    if (!row) throw new NotFoundException('Product not found');
  }
}
