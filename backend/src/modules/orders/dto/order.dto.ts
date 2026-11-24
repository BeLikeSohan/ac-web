import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
] as const;

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Invalid date');

export const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(ORDER_STATUSES).optional(),
  /** Inclusive range on created_at, UTC dates. */
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  /** Up to 6 digits: order number. Anything longer: phone substring. */
  q: z.string().trim().max(50).optional(),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(['shipped', 'delivered', 'cancelled']),
});

export class ListOrdersQueryDto extends createZodDto(listOrdersQuerySchema) {}
export class UpdateOrderStatusDto extends createZodDto(
  updateOrderStatusSchema,
) {}
