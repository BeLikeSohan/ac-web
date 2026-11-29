import { z } from 'zod';

export const INTENTS = [
  'browse',
  'order',
  'provide_details',
  'confirm',
  'cancel',
  'order_status',
  'smalltalk',
] as const;
export type Intent = (typeof INTENTS)[number];

/** What the model returns for each customer message. Validated before anything uses it. */
export const chatTurnSchema = z.object({
  reply: z.string(),
  intent: z.enum(INTENTS),
  order: z.object({
    productId: z.string().nullable(),
    quantity: z.number().nullable(),
    size: z.string().nullable(),
    color: z.string().nullable(),
    customerName: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
  }),
  /** Ids from PRODUCT DATA that the reply names; their photos are sent with it. */
  productIds: z.array(z.string()).max(20).default([]),
});
export type ChatTurn = z.infer<typeof chatTurnSchema>;
export type OrderFields = ChatTurn['order'];

const nullable = (type: string) => ({ type: [type, 'null'] });

/** Same shape as chatTurnSchema, in the form OpenAI structured outputs (strict) wants. */
export const chatTurnJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'intent', 'order', 'productIds'],
  properties: {
    reply: { type: 'string' },
    intent: { type: 'string', enum: [...INTENTS] },
    order: {
      type: 'object',
      additionalProperties: false,
      required: [
        'productId',
        'quantity',
        'size',
        'color',
        'customerName',
        'phone',
        'address',
      ],
      properties: {
        productId: nullable('string'),
        quantity: nullable('integer'),
        size: nullable('string'),
        color: nullable('string'),
        customerName: nullable('string'),
        phone: nullable('string'),
        address: nullable('string'),
      },
    },
    productIds: { type: 'array', items: { type: 'string' } },
  },
} as const;
