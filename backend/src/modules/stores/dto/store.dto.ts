import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { BOT_TONES } from '../../../db/schema';

/** Max length of the merchant's custom bot personality text. */
export const BOT_PERSONA_MAX_LENGTH = 1000;
/** Max length of the merchant's shop info text. */
export const SHOP_INFO_MAX_LENGTH = 2000;

const name = z.string().trim().min(1).max(100);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Must be a 3-letter currency code');
const botTone = z.enum(BOT_TONES);
const botPersona = z.string().trim().max(BOT_PERSONA_MAX_LENGTH);
const shopInfo = z.string().trim().max(SHOP_INFO_MAX_LENGTH);

export const createStoreSchema = z.object({
  name,
  currency: currency.optional(),
  bot_tone: botTone.optional(),
  bot_persona: botPersona.optional(),
  shop_info: shopInfo.optional(),
});

export const updateStoreSchema = z
  .object({
    name: name.optional(),
    currency: currency.optional(),
    bot_tone: botTone.optional(),
    bot_persona: botPersona.nullable().optional(),
    shop_info: shopInfo.nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one field is required',
  });

export class CreateStoreDto extends createZodDto(createStoreSchema) {}
export class UpdateStoreDto extends createZodDto(updateStoreSchema) {}
