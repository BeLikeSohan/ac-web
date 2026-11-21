import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { MerchantProfile } from '../../modules/merchants/merchants.service';
import { StoresService, StoreView } from '../../modules/stores/stores.service';

export type StoreRequest = Request & {
  merchant: MerchantProfile;
  store: StoreView;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Use on routes under `stores/:storeId/...`. Loads the store only if it belongs to the
 * authenticated merchant; otherwise 404 (not 403) so store ids can't be probed.
 */
@Injectable()
export class StoreAccessGuard implements CanActivate {
  constructor(private readonly stores: StoresService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<StoreRequest>();
    const storeId = req.params.storeId;
    // Guards run before pipes, so validate here to avoid a Postgres cast error (500).
    if (typeof storeId !== 'string' || !UUID_RE.test(storeId)) {
      throw new BadRequestException('Validation failed (uuid is expected)');
    }
    const store = await this.stores.findOwned(storeId, req.merchant.id);
    if (!store) throw new NotFoundException('Store not found');
    req.store = store;
    return true;
  }
}
