import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import { Database, DRIZZLE } from '../../db/db.module';
import { stores } from '../../db/schema';
import { toStoreView, StoreView } from '../../modules/stores/stores.service';
import { TelegramPollingService } from './telegram-polling.service';
import { TelegramApiError, TelegramService } from './telegram.service';

/** Connects / disconnects a store's Telegram bot. storeId always comes from the guard. */
@Injectable()
export class TelegramConnectionService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly telegram: TelegramService,
    private readonly polling: TelegramPollingService,
  ) {}

  async connect(storeId: string, botToken: string): Promise<StoreView> {
    let username: string;
    try {
      ({ username } = await this.telegram.getMe(botToken));
    } catch (err) {
      if (err instanceof TelegramApiError && err.status === 401) {
        throw new BadRequestException(
          'Telegram rejected this bot token. Copy it again from @BotFather.',
        );
      }
      throw new BadRequestException(
        'Could not reach Telegram to check the token. Try again in a moment.',
      );
    }

    // Two stores polling one bot would fight over its updates (409 Conflict).
    const [other] = await this.db
      .select({ id: stores.id })
      .from(stores)
      .where(
        and(eq(stores.telegramBotToken, botToken), ne(stores.id, storeId)),
      );
    if (other) {
      throw new ConflictException(
        'This bot is already connected to another store.',
      );
    }

    // getUpdates does not work while a webhook is set (e.g. from another tool).
    await this.telegram.deleteWebhook(botToken);

    const [row] = await this.db
      .update(stores)
      .set({
        telegramBotToken: botToken,
        telegramBotUsername: username,
        telegramUpdateOffset: 0,
        updatedAt: new Date(),
      })
      .where(eq(stores.id, storeId))
      .returning();
    this.polling.start(storeId);
    return toStoreView(row);
  }

  async disconnect(storeId: string): Promise<StoreView> {
    this.polling.stop(storeId);
    const [row] = await this.db
      .update(stores)
      .set({
        telegramBotToken: null,
        telegramBotUsername: null,
        telegramUpdateOffset: 0,
        updatedAt: new Date(),
      })
      .where(eq(stores.id, storeId))
      .returning();
    return toStoreView(row);
  }
}
