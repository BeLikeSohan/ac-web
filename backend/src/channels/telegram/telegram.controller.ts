import { Body, Controller, Delete, Post, UseGuards } from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { StoreView } from '../../modules/stores/stores.service';
import { ConnectTelegramDto } from './dto/telegram.dto';
import { TelegramConnectionService } from './telegram-connection.service';

/** Merchant-facing: connect / disconnect the store's Telegram bot. */
@Controller('stores/:storeId/telegram')
@UseGuards(StoreAccessGuard)
export class TelegramController {
  constructor(private readonly connection: TelegramConnectionService) {}

  @Post()
  connect(
    @CurrentStore() store: StoreView,
    @Body() { bot_token }: ConnectTelegramDto,
  ) {
    return this.connection.connect(store.id, bot_token);
  }

  @Delete()
  disconnect(@CurrentStore() store: StoreView) {
    return this.connection.disconnect(store.id);
  }
}
