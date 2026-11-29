import { Injectable, Logger } from '@nestjs/common';
import type { OutgoingReply, ReplyImage } from '../../core/types';
import { StorageService } from '../../storage/storage.service';

const API_BASE = 'https://api.telegram.org';
const TIMEOUT_MS = 10_000;
/** Telegram's limits: a media group has 2-10 items, a caption at most 1024 chars. */
const MAX_GROUP = 10;
const MAX_CAPTION = 1024;

/** Seconds Telegram holds a getUpdates request open waiting for new messages. */
export const LONG_POLL_SECONDS = 25;

export class TelegramApiError extends Error {
  /** HTTP status from Telegram (401 = bad/revoked token, 409 = another poller or a webhook). */
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** The parts of a Telegram Update this bot reads. */
export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: 'private' | 'group' | 'supergroup' | 'channel' };
    from?: {
      id: number;
      is_bot: boolean;
      first_name?: string;
      last_name?: string;
      username?: string;
    };
    text?: string;
    caption?: string;
    photo?: unknown[];
  };
}

/**
 * Sends replies through the Telegram Bot API. The bot token is only ever part of the
 * request URL and is never logged.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(private readonly storage: StorageService) {}

  /** The bot's own account; fails with status 401 for a bad token. */
  async getMe(botToken: string): Promise<{ id: number; username: string }> {
    return (await this.call(botToken, 'getMe', {})) as {
      id: number;
      username: string;
    };
  }

  /** getUpdates refuses to work while a webhook is set, so connecting clears any old one. */
  async deleteWebhook(botToken: string): Promise<void> {
    await this.call(botToken, 'deleteWebhook', {
      drop_pending_updates: false,
    });
  }

  /** Long poll: resolves as soon as there are updates, or empty after LONG_POLL_SECONDS. */
  async getUpdates(
    botToken: string,
    offset: number,
    signal?: AbortSignal,
  ): Promise<TelegramUpdate[]> {
    return (await this.call(
      botToken,
      'getUpdates',
      { offset, timeout: LONG_POLL_SECONDS, allowed_updates: ['message'] },
      { timeoutMs: (LONG_POLL_SECONDS + 10) * 1000, signal },
    )) as TelegramUpdate[];
  }

  /** "typing…" indicator while the bot thinks. Best effort. */
  async sendTyping(botToken: string, chatId: number): Promise<void> {
    await this.call(botToken, 'sendChatAction', {
      chat_id: chatId,
      action: 'typing',
    }).catch(() => undefined);
  }

  /**
   * Text first, then the product photos (sendPhoto for one, sendMediaGroup for more).
   * A photo problem never loses the text: it is logged and the text stays delivered.
   */
  async sendReply(
    botToken: string,
    chatId: string | number,
    reply: OutgoingReply,
  ): Promise<void> {
    await this.call(botToken, 'sendMessage', {
      chat_id: chatId,
      text: reply.text,
    });
    const images = (reply.images ?? []).slice(0, MAX_GROUP);
    if (images.length === 0) return;
    try {
      await this.sendPhotos(botToken, chatId, images);
    } catch (err) {
      this.logger.warn(
        `Sending ${images.length} product photo(s) failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  private async sendPhotos(
    botToken: string,
    chatId: string | number,
    images: ReplyImage[],
  ): Promise<void> {
    const form = new FormData();
    form.set('chat_id', String(chatId));
    const caption = (img: ReplyImage) => img.productName.slice(0, MAX_CAPTION);

    if (images.length === 1) {
      const photo = await this.photo(images[0]);
      if (typeof photo === 'string') form.set('photo', photo);
      else form.set('photo', photo, 'photo');
      form.set('caption', caption(images[0]));
      await this.call(botToken, 'sendPhoto', form);
      return;
    }

    const media: { type: 'photo'; media: string; caption: string }[] = [];
    for (const [i, img] of images.entries()) {
      const photo = await this.photo(img);
      let ref = photo as string;
      if (typeof photo !== 'string') {
        form.set(`photo${i}`, photo, `photo${i}`);
        ref = `attach://photo${i}`;
      }
      media.push({ type: 'photo', media: ref, caption: caption(img) });
    }
    form.set('media', JSON.stringify(media));
    await this.call(botToken, 'sendMediaGroup', form);
  }

  /**
   * Images in our storage are uploaded as bytes, because the storage URL is usually not
   * reachable from Telegram's servers. External URLs are passed as they are.
   */
  private async photo(img: ReplyImage): Promise<string | Blob> {
    if (!img.storageKey) return img.url;
    const { body, contentType } = await this.storage.getObject(img.storageKey);
    return new Blob([new Uint8Array(body)], { type: contentType });
  }

  private async call(
    botToken: string,
    method: string,
    body: Record<string, unknown> | FormData,
    opts: { timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<unknown> {
    const isForm = body instanceof FormData;
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/bot${botToken}/${method}`, {
        method: 'POST',
        headers: isForm ? undefined : { 'Content-Type': 'application/json' },
        body: isForm ? body : JSON.stringify(body),
        signal: opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout,
      });
    } catch (err) {
      // Only the error name: messages can contain the request URL, i.e. the token.
      throw new TelegramApiError(
        `Telegram ${method} request failed: ${err instanceof Error ? err.name : 'error'}`,
      );
    }
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: unknown;
      description?: string;
    } | null;
    if (!res.ok || !json?.ok) {
      throw new TelegramApiError(
        `Telegram ${method} failed (${res.status}): ${json?.description ?? 'no description'}`,
        res.status,
      );
    }
    return json.result;
  }
}
