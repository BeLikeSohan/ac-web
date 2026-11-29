import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import { ChatService } from '../../core/chat.service';
import type { StoreView } from '../stores/stores.service';
import { PlaygroundChatDto, SessionParamDto } from './dto/playground.dto';

/** Lets a merchant try the bot without Telegram. The store comes from the guard. */
@Controller('stores/:storeId/playground')
@UseGuards(StoreAccessGuard)
export class PlaygroundController {
  constructor(private readonly chat: ChatService) {}

  @Post('chat')
  @HttpCode(200)
  async send(
    @CurrentStore() store: StoreView,
    @Body() { sessionId, text }: PlaygroundChatDto,
  ) {
    const reply = await this.chat.handleIncomingMessage({
      storeId: store.id,
      channel: 'playground',
      channelUserId: sessionId,
      text,
      receivedAt: new Date(),
    });
    const draft = await this.chat.getDraft(store.id, 'playground', sessionId);
    const images = (reply.images ?? []).map((i) => ({
      product_id: i.productId,
      product_name: i.productName,
      url: i.url,
    }));
    return { reply: reply.text, images, debug: reply.debug ?? null, draft };
  }

  @Get(':sessionId/history')
  async history(
    @CurrentStore() store: StoreView,
    @Param() { sessionId }: SessionParamDto,
  ) {
    const rows = await this.chat.getHistory(store.id, 'playground', sessionId);
    return { messages: rows };
  }

  /** Order draft of a session's conversation, so a resumed chat shows it straight away. */
  @Get(':sessionId/draft')
  async draft(
    @CurrentStore() store: StoreView,
    @Param() { sessionId }: SessionParamDto,
  ) {
    return {
      draft: await this.chat.getDraft(store.id, 'playground', sessionId),
    };
  }
}
