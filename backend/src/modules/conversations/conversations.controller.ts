import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { StoreView } from '../stores/stores.service';
import { ConversationsService } from './conversations.service';
import { ListConversationsQueryDto } from './dto/conversation.dto';

/** The store id always comes from the guard-verified `store`. */
@Controller('stores/:storeId/conversations')
@UseGuards(StoreAccessGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(
    @CurrentStore() store: StoreView,
    @Query() query: ListConversationsQueryDto,
  ) {
    return this.conversations.list(store.id, query);
  }

  @Get(':conversationId/messages')
  messages(
    @CurrentStore() store: StoreView,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
  ) {
    return this.conversations.messages(store.id, conversationId);
  }
}
