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
  bot_persona: string | null;
  telegram_connected: boolean;
  /** Without the leading @. Optional: only present once the Telegram part of the backend ships it. */
  telegram_bot_username?: string | null;
}

export interface AuthResponse {
  token: string;
  merchant: Merchant;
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
  image_url: string | null;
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
