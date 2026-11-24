import { z } from 'zod';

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
  image_url: z
    .string()
    .trim()
    .refine((v) => v === '' || /^https?:\/\/\S+$/.test(v), 'Enter a full link starting with http:// or https://'),
  sizes: z.array(z.string()),
  colors: z.array(z.string()),
  tags: z.array(z.string()),
});

export const storeSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Please enter a store name').max(100),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter code, e.g. BDT'),
  bot_persona: z.string().trim().max(2000, 'Keep it under 2000 characters'),
});

export const telegramTokenSchema = z.object({
  bot_token: z
    .string()
    .trim()
    .regex(/^\d+:[\w-]{20,}$/, 'That does not look like a bot token. It looks like 123456:ABC-DEF…'),
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
export type StoreSettingsValues = z.infer<typeof storeSettingsSchema>;
export type TelegramTokenValues = z.infer<typeof telegramTokenSchema>;
