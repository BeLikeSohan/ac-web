import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(300),
  k: z.coerce.number().int().min(1).max(20).default(5),
});

export class SearchQueryDto extends createZodDto(searchQuerySchema) {}
