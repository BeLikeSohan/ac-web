import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Keeps stock + adjust comfortably inside Postgres int4. */
const MAX_STOCK = 1_000_000_000;

const hasAtMostTwoDecimals = (v: number) =>
  Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

const attributeValue = z.union([
  z.string().max(200),
  z.array(z.string().max(200)).max(50),
  z.number(),
]);

const productFields = {
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  category: z.string().trim().min(1).max(100).nullable().optional(),
  price: z
    .number()
    .positive()
    .max(9_999_999_999.99)
    .refine(hasAtMostTwoDecimals, 'At most 2 decimal places'),
  sku: z.string().trim().min(1).max(64),
  stock_quantity: z.number().int().min(0).max(MAX_STOCK),
  /** Flat object: values are string | string[] | number. */
  attributes: z
    .record(z.string().max(100), attributeValue)
    .nullable()
    .optional(),
  image_url: z.string().trim().url().max(2048).nullable().optional(),
  is_active: z.boolean(),
};

export const createProductSchema = z.object({
  ...productFields,
  stock_quantity: productFields.stock_quantity.optional(),
  is_active: productFields.is_active.optional(),
});

export const updateProductSchema = z
  .object(productFields)
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field is required',
  });

export const updateStockSchema = z
  .object({
    set: z.number().int().min(0).max(MAX_STOCK).optional(),
    adjust: z.number().int().min(-MAX_STOCK).max(MAX_STOCK).optional(),
  })
  .refine((v) => (v.set === undefined) !== (v.adjust === undefined), {
    message: 'Provide exactly one of "set" or "adjust"',
  });

export const SORT_FIELDS = ['name', 'price', 'stock', 'updated'] as const;

export const listProductsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  category: z.string().trim().max(100).optional(),
  inStock: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: z.enum(SORT_FIELDS).default('updated'),
  /** Defaults: `desc` for `updated`, `asc` for everything else. */
  order: z.enum(['asc', 'desc']).optional(),
});

export class CreateProductDto extends createZodDto(createProductSchema) {}
export class UpdateProductDto extends createZodDto(updateProductSchema) {}
export class UpdateStockDto extends createZodDto(updateStockSchema) {}
export class ListProductsQueryDto extends createZodDto(
  listProductsQuerySchema,
) {}
