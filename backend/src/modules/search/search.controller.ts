import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import { RetrievalService } from '../../core/retrieval.service';
import type { StoreView } from '../stores/stores.service';
import { SearchQueryDto } from './dto/search.dto';

/** Merchant debug view of what the bot would retrieve. The store comes from the guard. */
@Controller('stores/:storeId/search')
@UseGuards(StoreAccessGuard)
export class SearchController {
  constructor(private readonly retrieval: RetrievalService) {}

  @Get()
  async search(
    @CurrentStore() store: StoreView,
    @Query() { q, k }: SearchQueryDto,
  ) {
    const results = await this.retrieval.searchProducts(store.id, q, { k });
    return {
      query: q,
      results: results.map((r) => ({
        id: r.id,
        sku: r.sku,
        name: r.name,
        category: r.category,
        price: r.price,
        stock_quantity: r.stockQuantity,
        similarity: Number(r.similarity.toFixed(4)),
        match_type: r.matchType,
      })),
    };
  }
}
