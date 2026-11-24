import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { StoreView } from '../stores/stores.service';
import { ListOrdersQueryDto, UpdateOrderStatusDto } from './dto/order.dto';
import { OrdersService } from './orders.service';

/** The store id always comes from the guard-verified `store`, never from the body. */
@Controller('stores/:storeId/orders')
@UseGuards(StoreAccessGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentStore() store: StoreView, @Query() query: ListOrdersQueryDto) {
    return this.orders.list(store.id, query);
  }

  @Get(':orderId')
  get(
    @CurrentStore() store: StoreView,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.orders.get(store.id, orderId);
  }

  @Patch(':orderId/status')
  updateStatus(
    @CurrentStore() store: StoreView,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.orders.updateStatus(store.id, orderId, dto.status);
  }
}
