import { z } from 'zod';
import { BOT_PERSONA_MAX_LENGTH, BOT_TONES } from './botTones';

const email = z.string().trim().min(1, 'Please enter your email').pipe(z.email('Please enter a valid email'));

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Please enter your password'),
});

export const signupSchema = z.object({
  name: z.string().trim().min(1, 'Please enter your name').max(100),
  email,
  password: z.string().min(8, 'Password must be at least 8 characters').max(72, 'Password is too long'),
});

export const createStoreSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a store name').max(100),
});

export type LoginValues = z.infer<typeof loginSchema>;
export type SignupValues = z.infer<typeof signupSchema>;
export type CreateStoreValues = z.infer<typeof createStoreSchema>;

// ---- Products & settings ----

const numberString = (label: string) =>
  z.string().trim().min(1, `Please enter ${label}`);

export const productFormSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a product name').max(200),
  sku: z.string().trim().min(1, 'Please enter a SKU').max(64),
  category: z.string().trim().max(100),
  price: numberString('a price').refine((v) => Number(v) > 0, 'Price must be greater than 0'),
  stock: numberString('the stock').refine(
    (v) => Number.isInteger(Number(v)) && Number(v) >= 0,
    'Stock must be 0 or more (whole number)',
  ),
  description: z.string().trim().max(5000),
  sizes: z.array(z.string()),
  colors: z.array(z.string()),
  tags: z.array(z.string()),
});

/** The short product form used during onboarding. */
export const quickProductSchema = productFormSchema.pick({ name: true, sku: true, category: true, price: true, stock: true });

export const storeSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a store name').max(100),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter code, e.g. BDT'),
});

export const botPersonalitySchema = z.object({
  bot_tone: z.enum(BOT_TONES),
  bot_persona: z.string().trim().max(BOT_PERSONA_MAX_LENGTH, `Keep it under ${BOT_PERSONA_MAX_LENGTH} characters`),
});

/** Same limit as the backend (SHOP_INFO_MAX_LENGTH in store.dto.ts). */
export const SHOP_INFO_MAX_LENGTH = 2000;

export const shopInfoSchema = z.object({
  shop_info: z.string().trim().max(SHOP_INFO_MAX_LENGTH, `Keep it under ${SHOP_INFO_MAX_LENGTH} characters`),
});

export const onboardingShopSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a shop name').max(100),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter code, e.g. BDT'),
  shop_info: z.string().trim().max(SHOP_INFO_MAX_LENGTH, `Keep it under ${SHOP_INFO_MAX_LENGTH} characters`),
});

export const whatsappConnectSchema = z.object({
  phone: z
    .string()
    .trim()
    .refine((v) => /^\+?\d{10,15}$/.test(v.replace(/[\s-]/g, '')), 'Enter the number with country code, e.g. +8801712345678'),
  phone_number_id: z.string().trim().regex(/^\d{10,20}$/, 'The Phone number ID is a long number from WhatsApp Manager'),
  access_token: z.string().trim().min(20, 'Paste the access token from your Meta app'),
});

export const telegramTokenSchema = z.object({
  bot_token: z
    .string()
    .trim()
    .regex(/^\d+:[\w-]{20,}$/, 'That does not look like a bot token. It looks like 123456:ABC-DEF…'),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
export type StoreSettingsValues = z.infer<typeof storeSettingsSchema>;
export type BotPersonalityValues = z.infer<typeof botPersonalitySchema>;
export type ShopInfoValues = z.infer<typeof shopInfoSchema>;
export type WhatsAppConnectValues = z.infer<typeof whatsappConnectSchema>;
export type QuickProductValues = z.infer<typeof quickProductSchema>;
export type OnboardingShopValues = z.infer<typeof onboardingShopSchema>;
export type TelegramTokenValues =z.infer<typeof telegramTokenSchema>;
