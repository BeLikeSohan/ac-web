import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { RetrievalService } from './retrieval.service';

/** The conversational core. Later parts add ChatService and OrderFlowService here. */
@Module({
  imports: [AiModule],
  providers: [RetrievalService],
  exports: [RetrievalService],
})
export class CoreModule {}
