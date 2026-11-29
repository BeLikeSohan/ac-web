import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';
import { AppConfigService } from '../../config/app-config.service';
import { ChatService } from '../../core/chat.service';
import { Database, DRIZZLE } from '../../db/db.module';
import { stores } from '../../db/schema';
import {
  TelegramApiError,
  TelegramService,
  TelegramUpdate,
} from './telegram.service';

const MAX_BACKOFF_MS = 60_000;

const welcome = (storeName: string) =>
  `Hi! Welcome to ${storeName}. Ask me about any product, price or stock.\n` +
  `আসসালামু আলাইকুম! ${storeName}-এ স্বাগতম। যেকোনো পণ্যের কথা জিজ্ঞেস করুন।`;

/**
 * Receives Telegram messages by long polling (getUpdates), one loop per connected store.
 * The store is the one whose bot token received the update, never anything in the
 * message. Only one process may poll a bot, so TELEGRAM_POLLING=false on extra instances.
 */
@Injectable()
export class TelegramPollingService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(TelegramPollingService.name);
  private readonly loops = new Map<string, AbortController>();

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly telegram: TelegramService,
    private readonly chat: ChatService,
    private readonly config: AppConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.telegramPolling) return;
    const connected = await this.db
      .select({ id: stores.id })
      .from(stores)
      .where(isNotNull(stores.telegramBotToken));
    for (const s of connected) this.start(s.id);
    if (connected.length) {
      this.logger.log(
        `Telegram polling started for ${connected.length} store(s)`,
      );
    }
  }

  onApplicationShutdown(): void {
    for (const storeId of [...this.loops.keys()]) this.stop(storeId);
  }

  /** (Re)starts the store's loop. No-op when polling is disabled. */
  start(storeId: string): void {
    if (!this.config.telegramPolling) return;
    this.stop(storeId);
    const ctrl = new AbortController();
    this.loops.set(storeId, ctrl);
    void this.run(storeId, ctrl.signal).finally(() => {
      if (this.loops.get(storeId) === ctrl) this.loops.delete(storeId);
    });
  }

  stop(storeId: string): void {
    this.loops.get(storeId)?.abort();
    this.loops.delete(storeId);
  }

  isPolling(storeId: string): boolean {
    return this.loops.has(storeId);
  }

  private async run(storeId: string, signal: AbortSignal): Promise<void> {
    let failures = 0;
    while (!signal.aborted) {
      // Re-read each round: picks up a disconnect or a new token.
      const [store] = await this.db
        .select({
          name: stores.name,
          token: stores.telegramBotToken,
          offset: stores.telegramUpdateOffset,
        })
        .from(stores)
        .where(eq(stores.id, storeId));
      if (!store?.token) return;

      try {
        const updates = await this.telegram.getUpdates(
          store.token,
          store.offset,
          signal,
        );
        failures = 0;
        if (updates.length === 0 || signal.aborted) continue;
        await this.handleUpdates(storeId, store.name, store.token, updates);
        const next = Math.max(...updates.map((u) => u.update_id)) + 1;
        // Only advance if the token is unchanged (a reconnect resets the offset).
        await this.db
          .update(stores)
          .set({ telegramUpdateOffset: next })
          .where(
            and(
              eq(stores.id, storeId),
              eq(stores.telegramBotToken, store.token),
            ),
          );
      } catch (err) {
        if (signal.aborted) return;
        const status = err instanceof TelegramApiError ? err.status : undefined;
        const msg = err instanceof Error ? err.message : String(err);
        if (status === 401 || status === 404) {
          this.logger.error(
            `Telegram rejected the bot token of store ${storeId}; polling stopped. Reconnect the bot in Settings. (${msg})`,
          );
          return;
        }
        failures++;
        const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** failures);
        this.logger.warn(
          `Telegram polling error for store ${storeId}${
            status === 409
              ? ' (another process is polling this bot, or a webhook is set)'
              : ''
          }: ${msg}. Retrying in ${wait / 1000}s`,
        );
        await sleep(wait, signal);
      }
    }
  }

  /**
   * Chats are handled in parallel; messages within one chat in order, so a customer's
   * "yes" never overtakes the question it answers.
   */
  async handleUpdates(
    storeId: string,
    storeName: string,
    token: string,
    updates: TelegramUpdate[],
  ): Promise<void> {
    const byChat = new Map<number, TelegramUpdate[]>();
    for (const u of [...updates].sort((a, b) => a.update_id - b.update_id)) {
      const m = u.message;
      // Private chats with people only; groups/channels and other bots are ignored.
      if (!m || m.chat.type !== 'private' || !m.from || m.from.is_bot) continue;
      byChat.set(m.chat.id, [...(byChat.get(m.chat.id) ?? []), u]);
    }
    await Promise.all(
      [...byChat.values()].map(async (chatUpdates) => {
        for (const u of chatUpdates) {
          try {
            await this.handleMessage(storeId, storeName, token, u);
          } catch (err) {
            // Never block the queue on one bad message.
            this.logger.error(
              `Telegram update ${u.update_id} (store ${storeId}) failed: ${
                err instanceof Error ? err.message : String(err)
              }`,
            );
          }
        }
      }),
    );
  }

  private async handleMessage(
    storeId: string,
    storeName: string,
    token: string,
    update: TelegramUpdate,
  ): Promise<void> {
    const m = update.message!;
    const from = m.from!;
    const text = (m.text ?? m.caption ?? '').trim();

    if (/^\/start(@\w+)?(\s|$)/.test(text)) {
      await this.telegram.sendReply(token, m.chat.id, {
        text: welcome(storeName),
      });
      return;
    }

    await this.telegram.sendTyping(token, m.chat.id);
    const displayName =
      [from.first_name, from.last_name].filter(Boolean).join(' ') ||
      from.username ||
      undefined;
    const reply = await this.chat.handleIncomingMessage({
      storeId,
      channel: 'telegram',
      channelUserId: String(from.id),
      displayName,
      text: text || undefined,
      receivedAt: new Date(),
    });
    await this.telegram.sendReply(token, m.chat.id, reply);
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}
