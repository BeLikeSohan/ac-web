import { Module } from '@nestjs/common';
import { CoreModule } from '../../core/core.module';
import { StoresModule } from '../stores/stores.module';
import { PlaygroundController } from './playground.controller';

@Module({
  imports: [StoresModule, CoreModule],
  controllers: [PlaygroundController],
})
export class PlaygroundModule {}
