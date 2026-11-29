import { Module } from '@nestjs/common';
import { TelegramService } from './telegram.service';

/** Telegram Bot API (plain fetch). Sends OutgoingReply text and product photos. */
@Module({
  providers: [TelegramService],
  exports: [TelegramService],
})
export class TelegramModule {}
