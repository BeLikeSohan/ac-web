import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const connectTelegramSchema = z.object({
  // BotFather tokens look like "123456789:AAH...". Checked for real with getMe.
  bot_token: z
    .string()
    .trim()
    .regex(/^\d{5,}:[\w-]{30,}$/, 'This does not look like a BotFather token'),
});

export class ConnectTelegramDto extends createZodDto(connectTelegramSchema) {}
