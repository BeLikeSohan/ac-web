import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { AiModule } from '../../ai/ai.module';
import { AppConfigService } from '../../config/app-config.service';
import { StoresModule } from '../stores/stores.module';
import { MAX_IMAGES_PER_PRODUCT } from './product-images.service';
import { ProductsController } from './products.controller';
import { ProductEmbeddingService } from './product-embedding.service';
import { ProductImagesService } from './product-images.service';
import { ProductsService } from './products.service';

@Module({
  imports: [
    StoresModule,
    AiModule,
    // Uploads stay in memory (they go straight to object storage); multer stops reading
    // a file as soon as it passes the size limit, answering 413.
    MulterModule.registerAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        limits: {
          fileSize: config.imageMaxBytes,
          files: MAX_IMAGES_PER_PRODUCT,
        },
      }),
    }),
  ],
  controllers: [ProductsController],
  providers: [ProductsService, ProductEmbeddingService, ProductImagesService],
  exports: [ProductsService, ProductEmbeddingService, ProductImagesService],
})
export class ProductsModule {}
