import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const name = z.string().trim().min(1).max(100);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Must be a 3-letter currency code');
const botPersona = z.string().trim().max(2000);

export const createStoreSchema = z.object({
  name,
  currency: currency.optional(),
  bot_persona: botPersona.optional(),
});

export const updateStoreSchema = z
  .object({
    name: name.optional(),
    currency: currency.optional(),
    bot_persona: botPersona.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field is required',
  });

export class CreateStoreDto extends createZodDto(createStoreSchema) {}
export class UpdateStoreDto extends createZodDto(updateStoreSchema) {}
