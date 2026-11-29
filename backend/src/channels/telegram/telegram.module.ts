import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module';
import { StoresModule } from '../../modules/stores/stores.module';
import { TelegramConnectionService } from './telegram-connection.service';
import { TelegramPollingService } from './telegram-polling.service';
import { TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

/**
 * Telegram Bot API (plain fetch). Receives messages by long polling, sends replies with
 * product photos, and lets merchants connect / disconnect their bot.
 */
@Module({
  imports: [CoreModule, StoresModule],
  controllers: [TelegramController],
  providers: [
    TelegramService,
    TelegramPollingService,
    TelegramConnectionService,
  ],
  exports: [TelegramService, TelegramPollingService],
})
export class TelegramModule {}
