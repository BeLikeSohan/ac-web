import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { ChatService } from './chat.service';
import { OrderFlowService } from './order-flow.service';
import { RetrievalService } from './retrieval.service';

/** The conversational core. Retrieval, the order state machine and the chat pipeline. */
@Module({
  imports: [AiModule, OrdersModule],
  providers: [RetrievalService, OrderFlowService, ChatService],
  exports: [RetrievalService, ChatService],
})
export class CoreModule {}
