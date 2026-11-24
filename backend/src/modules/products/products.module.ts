import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { StoresModule } from '../stores/stores.module';
import { ProductsController } from './products.controller';
import { ProductEmbeddingService } from './product-embedding.service';
import { ProductsService } from './products.service';

@Module({
  imports: [StoresModule, AiModule],
  controllers: [ProductsController],
  providers: [ProductsService, ProductEmbeddingService],
  exports: [ProductsService, ProductEmbeddingService],
})
export class ProductsModule {}
