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
}

export interface AuthResponse {
  token: string;
  merchant: Merchant;
}
