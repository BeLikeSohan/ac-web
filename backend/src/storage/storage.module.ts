import { Global, Module } from '@nestjs/common';
import { StorageService } from './storage.service';

/** Global so there is exactly one S3 client (and one bucket check) per app. */
@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
