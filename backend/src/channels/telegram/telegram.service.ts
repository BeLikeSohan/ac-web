import { Injectable, Logger } from '@nestjs/common';
import type { OutgoingReply, ReplyImage } from '../../core/types';
import { StorageService } from '../../storage/storage.service';

const API_BASE = 'https://api.telegram.org';
const TIMEOUT_MS = 10_000;
/** Telegram's limits: a media group has 2-10 items, a caption at most 1024 chars. */
const MAX_GROUP = 10;
const MAX_CAPTION = 1024;

export class TelegramApiError extends Error {}

/**
 * Sends replies through the Telegram Bot API. The bot token is only ever part of the
 * request URL and is never logged.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);

  constructor(private readonly storage: StorageService) {}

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
  ): Promise<unknown> {
    const isForm = body instanceof FormData;
    let res: Response;
    try {
      res = await fetch(`${API_BASE}/bot${botToken}/${method}`, {
        method: 'POST',
        headers: isForm ? undefined : { 'Content-Type': 'application/json' },
        body: isForm ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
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
      );
    }
    return json.result;
  }
}
