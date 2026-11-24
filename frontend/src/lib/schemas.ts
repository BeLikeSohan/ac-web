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
