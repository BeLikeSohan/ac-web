import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const playgroundChatSchema = z.object({
  sessionId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[\w-]+$/, 'sessionId may only contain letters, digits, _ and -'),
  text: z.string().trim().min(1).max(2000),
});

export class PlaygroundChatDto extends createZodDto(playgroundChatSchema) {}

export const sessionParamSchema = z.object({
  sessionId: z.string().min(1).max(64),
});

export class SessionParamDto extends createZodDto(sessionParamSchema) {}
