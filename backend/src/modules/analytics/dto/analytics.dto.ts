import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const MAX_RANGE_DAYS = 366;

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Invalid date');

/** Inclusive Asia/Dhaka calendar dates. Defaults: last 30 days ending today. */
export const analyticsSummaryQuerySchema = z
  .object({ from: dateOnly.optional(), to: dateOnly.optional() })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '"from" must not be after "to"',
    path: ['from'],
  })
  .refine(
    (q) =>
      !q.from ||
      !q.to ||
      (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < MAX_RANGE_DAYS,
    { message: `Range is limited to ${MAX_RANGE_DAYS} days`, path: ['to'] },
  );

export class AnalyticsSummaryQueryDto extends createZodDto(
  analyticsSummaryQuerySchema,
) {}
