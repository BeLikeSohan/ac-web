import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentMerchant } from '../../common/decorators/current-merchant.decorator';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { MerchantProfile } from '../merchants/merchants.service';
import { CreateStoreDto, UpdateStoreDto } from './dto/store.dto';
import { StoresService, StoreView } from './stores.service';

@Controller('stores')
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Post()
  create(
    @CurrentMerchant() merchant: MerchantProfile,
    @Body() dto: CreateStoreDto,
  ) {
    return this.stores.create(merchant.id, dto);
  }

  @Get()
  list(@CurrentMerchant() merchant: MerchantProfile) {
    return this.stores.list(merchant.id);
  }

  @Get(':storeId')
  @UseGuards(StoreAccessGuard)
  get(
    @Param('storeId', ParseUUIDPipe) _storeId: string,
    @CurrentStore() store: StoreView,
  ) {
    return store;
  }

  @Patch(':storeId')
  @UseGuards(StoreAccessGuard)
  update(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentMerchant() merchant: MerchantProfile,
    @Body() dto: UpdateStoreDto,
  ) {
    return this.stores.update(storeId, merchant.id, dto);
  }

  @Delete(':storeId')
  @UseGuards(StoreAccessGuard)
  @HttpCode(204)
  async remove(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentMerchant() merchant: MerchantProfile,
  ): Promise<void> {
    await this.stores.remove(storeId, merchant.id);
  }
}
