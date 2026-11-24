import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { ChatService } from './chat.service';
import { RetrievalService } from './retrieval.service';

/** The conversational core. Later parts add OrderFlowService here. */
@Module({
  imports: [AiModule],
  providers: [RetrievalService, ChatService],
  exports: [RetrievalService, ChatService],
})
export class CoreModule {}
