import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { StoreView } from '../stores/stores.service';
import { AnalyticsService } from './analytics.service';
import { AnalyticsSummaryQueryDto } from './dto/analytics.dto';

/** The store id always comes from the guard-verified `store`. */
@Controller('stores/:storeId/analytics')
@UseGuards(StoreAccessGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('summary')
  summary(
    @CurrentStore() store: StoreView,
    @Query() query: AnalyticsSummaryQueryDto,
  ) {
    return this.analytics.summary(store.id, query);
  }
}
