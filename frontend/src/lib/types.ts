import type { BotTone } from './botTones';

export interface Merchant {
  id: string;
  name: string;
  email: string;
}

export interface Store {
  id: string;
  name: string;
  slug: string;
  currency: string;
  /** Missing on stores cached before the tone setting existed. */
  bot_tone?: BotTone;
  bot_persona: string | null;
  /** What the shop sells, location, delivery, payment. Missing on stores cached before it existed. */
  shop_info?: string | null;
  telegram_connected: boolean;
  /** Without the leading @. */
  telegram_bot_username?: string | null;
}

export interface AuthResponse {
  token: string;
  merchant: Merchant;
}

export interface ProductImage {
  id: string;
  url: string;
  content_type: string;
  size_bytes: number;
  position: number;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  price: number;
  sku: string;
  stock_quantity: number;
  attributes: Record<string, unknown> | null;
  /** Primary image: the first uploaded image (or an older external URL). */
  image_url: string | null;
  /** Uploaded images, primary first. */
  images: ProductImage[];
  is_active: boolean;
  embedding_status: 'ready' | 'pending';
}

export interface ProductList {
  items: Product[];
  total: number;
  page: number;
  pageSize: number;
}

export type ProductSort = 'name' | 'price' | 'stock' | 'updated';

export interface ReindexResult {
  total: number;
  reindexed: number;
  skipped: number;
  failed: number;
}

export type OrderStatus = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

export interface Order {
  id: string;
  order_number: number;
  status: OrderStatus;
  customer_id: string;
  customer_name: string;
  phone: string;
  delivery_address: string;
  total_amount: number;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  size: string | null;
  color: string | null;
}

export interface OrderDetail extends Order {
  items: OrderItem[];
  customer: { id: string; channel: string; display_name: string | null; phone: string | null; address: string | null } | null;
  /** Used for the "View conversation" link; null/absent for orders without one. */
  conversation_id?: string | null;
}

export interface OrderList {
  items: (Order & { items: OrderItem[] })[];
  total: number;
  page: number;
  pageSize: number;
}

export type Channel = 'telegram' | 'messenger' | 'whatsapp' | 'playground';

export interface ConversationSummary {
  id: string;
  channel: Channel;
  state: 'browsing' | 'collecting_order' | 'confirming_order';
  customer: { id: string; display_name: string | null; channel_user_id: string };
  last_message: string | null;
  last_message_at: string;
  message_count: number;
}

export interface ConversationList {
  items: ConversationSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RetrievedProduct {
  id: string;
  name: string | null;
  similarity: number | null;
}

export interface Timings {
  retrievalMs: number;
  llmMs: number;
  totalMs: number;
}

export interface MessageMetadata {
  retrieved: RetrievedProduct[];
  timings: Timings | null;
  intent: string | null;
  state: string | null;
  order_number: number | null;
  /** Product photos sent with this reply. */
  images?: ReplyImage[];
}

export interface ChatMessage {
  id: string;
  role: 'customer' | 'assistant';
  content: string;
  created_at: string;
  metadata: MessageMetadata | null;
}

export interface PlaygroundDebug {
  retrieved: RetrievedProduct[];
  timings: Timings;
  intent?: string;
  state?: string;
}

export interface OrderDraft {
  state: string;
  product_name: string | null;
  quantity: number | null;
  size: string | null;
  color: string | null;
  customer_name: string | null;
  phone: string | null;
  address: string | null;
}

/** A photo the bot sent with its reply (always a product from the store's catalog). */
export interface ReplyImage {
  product_id: string;
  product_name: string;
  url: string;
}

export interface PlaygroundReply {
  reply: string;
  images: ReplyImage[];
  debug: PlaygroundDebug | null;
  draft: OrderDraft | null;
}

export interface AnalyticsSummary {
  from: string;
  to: string;
  timezone: string;
  sales: {
    totalOrders: number;
    revenue: number;
    averageOrderValue: number;
    ordersByDay: { date: string; orders: number; revenue: number }[];
    topProducts: { productId: string; name: string; quantity: number; revenue: number }[];
  };
  inventory: {
    lowStock: { productId: string; name: string; sku: string; stockQuantity: number }[];
    outOfStockCount: number;
    totalProducts: number;
  };
  bot: {
    conversations: number;
    customerMessages: number;
    /** 0..1, null when there were no conversations. */
    conversionRate: number | null;
    avgResponseMs: number | null;
    p95ResponseMs: number | null;
    /** 0..1, null when the bot sent no replies. */
    fallbackRate: number | null;
  };
}
