import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

/** Embedding size for text-embedding-3-small (dimensions). */
export const EMBEDDING_DIMENSIONS = 768;

export const channelEnum = pgEnum('channel', [
  'telegram',
  'messenger',
  'whatsapp',
  'playground',
]);
export const conversationStateEnum = pgEnum('conversation_state', [
  'browsing',
  'collecting_order',
  'confirming_order',
]);
export const messageRoleEnum = pgEnum('message_role', [
  'customer',
  'assistant',
]);
export const orderStatusEnum = pgEnum('order_status', [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
]);

/** Tone presets for the store's bot; the prompt turns each into style instructions. */
export const BOT_TONES = [
  'friendly',
  'casual',
  'formal',
  'professional',
  'playful',
] as const;
export type BotTone = (typeof BOT_TONES)[number];
export const botToneEnum = pgEnum('bot_tone', BOT_TONES);

const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`);
const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const merchants = pgTable(
  'merchants',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('merchants_email_lowercase', sql`${t.email} = lower(${t.email})`),
  ],
);

export const stores = pgTable(
  'stores',
  {
    id: id(),
    merchantId: uuid('merchant_id')
      .notNull()
      .references(() => merchants.id),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    currency: text('currency').notNull().default('BDT'),
    botTone: botToneEnum('bot_tone').notNull().default('friendly'),
    /** Merchant's custom personality (bot name, greeting, emoji...). Style guidance only. */
    botPersona: text('bot_persona'),
    /** Merchant-written facts about the shop (what it sells, location, delivery, payment). */
    shopInfo: text('shop_info'),
    telegramBotToken: text('telegram_bot_token'),
    /** Without the leading @, from Telegram's getMe when the bot was connected. */
    telegramBotUsername: text('telegram_bot_username'),
    /** Next getUpdates offset (last handled update_id + 1), so restarts don't re-process messages. */
    telegramUpdateOffset: bigint('telegram_update_offset', { mode: 'number' })
      .notNull()
      .default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('stores_merchant_id_idx').on(t.merchantId)],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category'),
    price: numeric('price', { precision: 12, scale: 2 }).notNull(),
    sku: text('sku').notNull(),
    stockQuantity: integer('stock_quantity').notNull().default(0),
    /** Free-form: sizes, colors, material, ... */
    attributes: jsonb('attributes').$type<Record<string, unknown>>(),
    imageUrl: text('image_url'),
    isActive: boolean('is_active').notNull().default(true),
    embedding: vector('embedding', { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingText: text('embedding_text'),
    embeddingUpdatedAt: timestamp('embedding_updated_at', {
      withTimezone: true,
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('products_store_sku_unique').on(t.storeId, t.sku),
    check('products_stock_non_negative', sql`${t.stockQuantity} >= 0`),
    index('products_store_id_idx').on(t.storeId),
    index('products_embedding_hnsw_idx').using(
      'hnsw',
      t.embedding.op('vector_cosine_ops'),
    ),
  ],
);

/**
 * Photos uploaded by the merchant, stored in object storage under
 * `<storeId>/<productId>/<uuid>.<ext>`. The lowest position is the primary image,
 * mirrored into products.image_url.
 */
export const productImages = pgTable(
  'product_images',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    objectKey: text('object_key').notNull().unique(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('product_images_store_product_idx').on(
      t.storeId,
      t.productId,
      t.position,
    ),
  ],
);

export const customers = pgTable(
  'customers',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    channel: channelEnum('channel').notNull(),
    channelUserId: text('channel_user_id').notNull(),
    displayName: text('display_name'),
    phone: text('phone'),
    address: text('address'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('customers_store_channel_user_unique').on(
      t.storeId,
      t.channel,
      t.channelUserId,
    ),
    index('customers_store_id_idx').on(t.storeId),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    channel: channelEnum('channel').notNull(),
    state: conversationStateEnum('state').notNull().default('browsing'),
    stateData: jsonb('state_data')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('conversations_store_id_idx').on(t.storeId),
    index('conversations_customer_id_idx').on(t.customerId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id),
    role: messageRoleEnum('role').notNull(),
    content: text('content').notNull(),
    imageUrl: text('image_url'),
    /** Later: retrieved product ids, intent, latency_ms. */
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('messages_store_id_idx').on(t.storeId),
    index('messages_conversation_created_idx').on(
      t.conversationId,
      t.createdAt,
    ),
    index('messages_store_created_idx').on(t.storeId, t.createdAt),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    conversationId: uuid('conversation_id').references(() => conversations.id),
    /** Sequential per store; assigned by backend code inside the order transaction. */
    orderNumber: integer('order_number').notNull(),
    status: orderStatusEnum('status').notNull().default('confirmed'),
    customerName: text('customer_name').notNull(),
    phone: text('phone').notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('orders_store_order_number_unique').on(t.storeId, t.orderNumber),
    index('orders_store_id_idx').on(t.storeId),
    index('orders_customer_id_idx').on(t.customerId),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    /** Snapshot at order time. */
    productName: text('product_name').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    quantity: integer('quantity').notNull(),
    size: text('size'),
    color: text('color'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('order_items_quantity_positive', sql`${t.quantity} > 0`),
    index('order_items_order_id_idx').on(t.orderId),
    index('order_items_product_id_idx').on(t.productId),
  ],
);

export type Merchant = typeof merchants.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type ProductImage = typeof productImages.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
