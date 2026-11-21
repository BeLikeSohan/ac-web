import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { StoreView } from '../../modules/stores/stores.service';
import type { StoreRequest } from '../guards/store-access.guard';

/** The store StoreAccessGuard loaded (already verified to belong to the merchant). */
export const CurrentStore = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): StoreView =>
    ctx.switchToHttp().getRequest<StoreRequest>().store,
);
