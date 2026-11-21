import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import type { Merchant } from '../../db/schema';
import {
  MerchantProfile,
  MerchantsService,
  toProfile,
} from '../merchants/merchants.service';
import type { LoginDto, SignupDto } from './dto/auth.dto';

export interface AuthResult {
  token: string;
  merchant: MerchantProfile;
}

const BCRYPT_COST = 10;
// Compared against when the email is unknown so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_COST);

@Injectable()
export class AuthService {
  constructor(
    private readonly merchants: MerchantsService,
    private readonly jwt: JwtService,
  ) {}

  async signup(dto: SignupDto): Promise<AuthResult> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_COST);
    const merchant = await this.merchants.create({
      name: dto.name,
      email: dto.email,
      passwordHash,
    });
    return this.issue(merchant);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const merchant = await this.merchants.findByEmail(dto.email);
    const ok = await bcrypt.compare(
      dto.password,
      merchant?.passwordHash ?? DUMMY_HASH,
    );
    if (!merchant || !ok) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issue(merchant);
  }

  private async issue(merchant: Merchant): Promise<AuthResult> {
    const token = await this.jwt.signAsync({ sub: merchant.id });
    return { token, merchant: toProfile(merchant) };
  }
}
