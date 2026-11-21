import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { MerchantProfile } from '../../modules/merchants/merchants.service';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard';

/** The merchant the JwtAuthGuard attached to the request. Only valid on non-public routes. */
export const CurrentMerchant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MerchantProfile =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().merchant,
);
