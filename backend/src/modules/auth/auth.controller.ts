import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentMerchant } from '../../common/decorators/current-merchant.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { MerchantProfile } from '../merchants/merchants.service';
import { AuthService } from './auth.service';
import { LoginDto, SignupDto } from './dto/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('signup')
  signup(@Body() dto: SignupDto) {
    return this.auth.signup(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Get('me')
  me(@CurrentMerchant() merchant: MerchantProfile): MerchantProfile {
    return merchant;
  }
}
