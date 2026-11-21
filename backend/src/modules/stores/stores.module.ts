import { Module } from '@nestjs/common';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import { StoresController } from './stores.controller';
import { StoresService } from './stores.service';

@Module({
  controllers: [StoresController],
  providers: [StoresService, StoreAccessGuard],
  exports: [StoresService, StoreAccessGuard],
})
export class StoresModule {}
