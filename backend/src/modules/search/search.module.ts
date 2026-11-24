import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module';
import { StoresModule } from '../stores/stores.module';
import { SearchController } from './search.controller';

@Module({
  imports: [StoresModule, CoreModule],
  controllers: [SearchController],
})
export class SearchModule {}
