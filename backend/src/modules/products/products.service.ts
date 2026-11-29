import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  isNotNull,
  lte,
  or,
  SQL,
  sql,
} from 'drizzle-orm';
import { isUniqueViolation } from '../../common/db-errors';
import { Database, DRIZZLE } from '../../db/db.module';
import { orderItems, Product, products } from '../../db/schema';
import type {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
  UpdateStockDto,
} from './dto/product.dto';
import { buildEmbeddingText } from './embedding.util';
import {
  ProductEmbeddingService,
  ReindexResult,
} from './product-embedding.service';
import {
  ProductImagesService,
  ProductImageView,
} from './product-images.service';

/**
 * Explicit column list: the embedding columns are never selected, so they can't leak
 * into API responses. Every read/returning in this file goes through it.
 */
const productColumns = {
  id: products.id,
  storeId: products.storeId,
  name: products.name,
  description: products.description,
  category: products.category,
  price: products.price,
  sku: products.sku,
  stockQuantity: products.stockQuantity,
  attributes: products.attributes,
  imageUrl: products.imageUrl,
  isActive: products.isActive,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
  // Only whether a vector exists; the vector itself is never selected.
  hasEmbedding: sql<boolean>`${products.embedding} is not null`,
};

type ProductRow = Omit<
  Product,
  'embedding' | 'embeddingText' | 'embeddingUpdatedAt'
> & { hasEmbedding: boolean };

/** API shape of a product (snake_case, price as a number). */
export interface ProductView {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  category: string | null;
  price: number;
  sku: string;
  stock_quantity: number;
  attributes: Record<string, unknown> | null;
  /** The primary image (mirrors the first uploaded image, if any). */
  image_url: string | null;
  /** Uploaded images, primary first. */
  images: ProductImageView[];
  is_active: boolean;
  /** 'pending' = no embedding yet (OpenAI was down); POST .../reindex fills it. */
  embedding_status: 'ready' | 'pending';
  created_at: Date;
  updated_at: Date;
}

export function toProductView(
  p: ProductRow,
  embedded: boolean = p.hasEmbedding,
  images: ProductImageView[] = [],
): ProductView {
  return {
    id: p.id,
    store_id: p.storeId,
    name: p.name,
    description: p.description,
    category: p.category,
    price: Number(p.price),
    sku: p.sku,
    stock_quantity: p.stockQuantity,
    attributes: p.attributes,
    image_url: p.imageUrl,
    images,
    is_active: p.isActive,
    embedding_status: embedded ? 'ready' : 'pending',
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
}

export interface ProductList {
  items: ProductView[];
  total: number;
  page: number;
  pageSize: number;
}

const SORT_COLUMNS = {
  name: products.name,
  price: products.price,
  stock: products.stockQuantity,
  updated: products.updatedAt,
} as const;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

@Injectable()
export class ProductsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly embeddings: ProductEmbeddingService,
    private readonly images: ProductImagesService,
  ) {}

  /** Attaches each product's uploaded images (one query for the whole page). */
  private async views(
    storeId: string,
    rows: ProductRow[],
    embedded?: boolean,
  ): Promise<ProductView[]> {
    const byProduct = await this.images.viewsByProduct(
      storeId,
      rows.map((r) => r.id),
    );
    return rows.map((r) =>
      toProductView(r, embedded ?? r.hasEmbedding, byProduct.get(r.id) ?? []),
    );
  }

  private async view(
    storeId: string,
    row: ProductRow,
    embedded?: boolean,
  ): Promise<ProductView> {
    const [v] = await this.views(storeId, [row], embedded);
    return v;
  }

  async list(
    storeId: string,
    query: ListProductsQueryDto,
  ): Promise<ProductList> {
    const { page, pageSize, q, category, inStock, sort } = query;
    const order = query.order ?? (sort === 'updated' ? 'desc' : 'asc');

    const filters: (SQL | undefined)[] = [eq(products.storeId, storeId)];
    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      filters.push(
        or(
          ilike(products.name, pattern),
          ilike(products.description, pattern),
          ilike(products.sku, pattern),
        ),
      );
    }
    if (category) filters.push(eq(products.category, category));
    if (inStock !== undefined) {
      filters.push(
        inStock
          ? gt(products.stockQuantity, 0)
          : lte(products.stockQuantity, 0),
      );
    }
    const where = and(...filters);

    const col = SORT_COLUMNS[sort];
    const dir = order === 'asc' ? asc : desc;

    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select(productColumns)
        .from(products)
        .where(where)
        // id as tiebreaker keeps pages stable.
        .orderBy(dir(col), asc(products.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(products)
        .where(where),
    ]);
    return { items: await this.views(storeId, rows), total, page, pageSize };
  }

  async categories(storeId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ category: products.category })
      .from(products)
      .where(and(eq(products.storeId, storeId), isNotNull(products.category)))
      .orderBy(asc(products.category));
    return rows.map((r) => r.category as string);
  }

  async create(storeId: string, dto: CreateProductDto): Promise<ProductView> {
    let row: ProductRow;
    try {
      [row] = await this.db
        .insert(products)
        .values({
          storeId,
          name: dto.name,
          description: dto.description ?? null,
          category: dto.category ?? null,
          price: dto.price.toFixed(2),
          sku: dto.sku,
          stockQuantity: dto.stock_quantity ?? 0,
          attributes: dto.attributes ?? null,
          imageUrl: dto.image_url ?? null,
          ...(dto.is_active !== undefined && { isActive: dto.is_active }),
        })
        .returning(productColumns);
    } catch (err) {
      throw this.mapWriteError(err);
    }
    // OpenAI trouble never fails the create: the product is saved with status 'pending'.
    const embedded = await this.embeddings.embedProduct(storeId, row);
    return this.view(storeId, row, embedded);
  }

  async get(storeId: string, productId: string): Promise<ProductView> {
    const [row] = await this.db
      .select(productColumns)
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, storeId)))
      .limit(1);
    if (!row) throw new NotFoundException('Product not found');
    return this.view(storeId, row);
  }

  async update(
    storeId: string,
    productId: string,
    dto: UpdateProductDto,
  ): Promise<ProductView> {
    let row: ProductRow | undefined;
    try {
      [row] = await this.db
        .update(products)
        .set({
          ...(dto.name !== undefined && { name: dto.name }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.category !== undefined && { category: dto.category }),
          ...(dto.price !== undefined && { price: dto.price.toFixed(2) }),
          ...(dto.sku !== undefined && { sku: dto.sku }),
          ...(dto.stock_quantity !== undefined && {
            stockQuantity: dto.stock_quantity,
          }),
          ...(dto.attributes !== undefined && { attributes: dto.attributes }),
          ...(dto.image_url !== undefined && { imageUrl: dto.image_url }),
          ...(dto.is_active !== undefined && { isActive: dto.is_active }),
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, productId), eq(products.storeId, storeId)))
        .returning(productColumns);
    } catch (err) {
      throw this.mapWriteError(err);
    }
    if (!row) throw new NotFoundException('Product not found');

    // Price, stock, sku etc. don't affect the embedding text, so they never re-embed.
    const textChanged =
      dto.name !== undefined ||
      dto.description !== undefined ||
      dto.category !== undefined ||
      dto.attributes !== undefined;
    if (!textChanged) return this.view(storeId, row);

    const [{ embeddingText }] = await this.db
      .select({ embeddingText: products.embeddingText })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
    if (row.hasEmbedding && embeddingText === buildEmbeddingText(row)) {
      return this.view(storeId, row);
    }
    const embedded = await this.embeddings.embedProduct(storeId, row);
    return this.view(storeId, row, embedded);
  }

  /** Embeds every product of this store whose embedding is missing or stale. */
  reindex(storeId: string): Promise<ReindexResult> {
    return this.embeddings.reindexStore(storeId);
  }

  /**
   * Stock is changed with a single conditional UPDATE, so concurrent adjusts can't
   * race and the result can never go below 0.
   */
  async updateStock(
    storeId: string,
    productId: string,
    dto: UpdateStockDto,
  ): Promise<ProductView> {
    const next =
      dto.set !== undefined
        ? sql`${dto.set}`
        : sql`${products.stockQuantity} + ${dto.adjust ?? 0}`;

    const [row] = await this.db
      .update(products)
      .set({ stockQuantity: next, updatedAt: new Date() })
      .where(
        and(
          eq(products.id, productId),
          eq(products.storeId, storeId),
          // `set` is validated >= 0 already; this guards `adjust`.
          gte(next, sql`0`),
        ),
      )
      .returning(productColumns);
    if (row) return this.view(storeId, row);

    // No row updated: either it doesn't exist (for this store) or would go negative.
    await this.get(storeId, productId);
    throw new ConflictException('Stock cannot go below 0');
  }

  /**
   * Hard-deletes a product nobody has ordered; otherwise archives it
   * (order history keeps pointing at the row).
   */
  async remove(
    storeId: string,
    productId: string,
  ): Promise<{ id: string; archived: boolean }> {
    const result = await this.db.transaction(async (tx) => {
      // Order creation locks this row too, so no order can slip in between check and delete.
      const [locked] = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.id, productId), eq(products.storeId, storeId)))
        .for('update');
      if (!locked) throw new NotFoundException('Product not found');

      const [ordered] = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(eq(orderItems.productId, productId))
        .limit(1);

      if (ordered) {
        await tx
          .update(products)
          .set({ isActive: false, updatedAt: new Date() })
          .where(
            and(eq(products.id, productId), eq(products.storeId, storeId)),
          );
        return { archived: true, imageKeys: [] as string[] };
      }
      // The image rows cascade with the product; their objects are removed below.
      const imageKeys = await this.images.objectKeys(storeId, productId);
      await tx
        .delete(products)
        .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
      return { archived: false, imageKeys };
    });
    await this.images.deleteObjectsQuietly(result.imageKeys);
    return { id: productId, archived: result.archived };
  }

  private mapWriteError(err: unknown): unknown {
    if (isUniqueViolation(err)) {
      return new ConflictException('SKU already exists in this store');
    }
    return err;
  }
}
