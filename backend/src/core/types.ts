import type { channelEnum } from '../db/schema';

export type Channel = (typeof channelEnum.enumValues)[number];

/** The one message format every channel converts to. */
export interface IncomingMessage {
  /** From the verified webhook / authenticated merchant, never from a request body. */
  storeId: string;
  channel: Channel;
  channelUserId: string;
  displayName?: string;
  text?: string;
  image?: { buffer: Buffer; mimeType: string };
  receivedAt: Date;
}

export interface ReplyDebug {
  /** similarity is null for products carried over from earlier turns. */
  retrieved: { id: string; name: string; similarity: number | null }[];
  timings: { retrievalMs: number; llmMs: number; totalMs: number };
  intent?: string;
  state?: string;
}

/** A photo of a product named in the reply. Only ever built from retrieved DB rows. */
export interface ReplyImage {
  productId: string;
  productName: string;
  /** Public URL (browsers, the dashboard). */
  url: string;
  /** Set for images in our object storage: channels can upload the bytes instead of the URL. */
  storageKey?: string;
}

/** The one reply format every channel converts from. */
export interface OutgoingReply {
  text: string;
  /** Photos of products the reply mentions, primary image per product. Empty/absent = none. */
  images?: ReplyImage[];
  debug?: ReplyDebug;
}
