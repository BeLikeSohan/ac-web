import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const listConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  channel: z
    .enum(['telegram', 'messenger', 'whatsapp', 'playground'])
    .optional(),
});

export class ListConversationsQueryDto extends createZodDto(
  listConversationsQuerySchema,
) {}
