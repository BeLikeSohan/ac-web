import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import type { Merchant } from '../../db/schema';
import { MerchantsService } from '../merchants/merchants.service';
import { AuthService } from './auth.service';

function row(overrides: Partial<Merchant> = {}): Merchant {
  return {
    id: 'm-1',
    name: 'Rina',
    email: 'rina@example.com',
    passwordHash: bcrypt.hashSync('correct-password', 4),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('AuthService', () => {
  let service: AuthService;
  const merchants = {
    create: jest.fn(),
    findByEmail: jest.fn(),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('signed.jwt.token') };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: MerchantsService, useValue: merchants },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  describe('signup', () => {
    it('stores a bcrypt hash (cost 10), never the plain password', async () => {
      merchants.create.mockImplementation((input) =>
        Promise.resolve(row({ passwordHash: input.passwordHash })),
      );

      await service.signup({
        name: 'Rina',
        email: 'rina@example.com',
        password: 'correct-password',
      });

      const { passwordHash } = merchants.create.mock.calls[0][0];
      expect(passwordHash).not.toBe('correct-password');
      expect(passwordHash).toMatch(/^\$2[aby]\$10\$/);
      expect(await bcrypt.compare('correct-password', passwordHash)).toBe(true);
    });

    it('returns a token and a profile without the hash, signing { sub }', async () => {
      merchants.create.mockResolvedValue(row());

      const result = await service.signup({
        name: 'Rina',
        email: 'rina@example.com',
        password: 'correct-password',
      });

      expect(result).toEqual({
        token: 'signed.jwt.token',
        merchant: { id: 'm-1', name: 'Rina', email: 'rina@example.com' },
      });
      expect(jwt.signAsync).toHaveBeenCalledWith({ sub: 'm-1' });
    });

    it('propagates a duplicate-email conflict', async () => {
      merchants.create.mockRejectedValue(new ConflictException());
      await expect(
        service.signup({ name: 'R', email: 'a@b.co', password: 'password1' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('login', () => {
    it('returns token and profile for correct credentials', async () => {
      merchants.findByEmail.mockResolvedValue(row());

      const result = await service.login({
        email: 'rina@example.com',
        password: 'correct-password',
      });

      expect(result.token).toBe('signed.jwt.token');
      expect(result.merchant).toEqual({
        id: 'm-1',
        name: 'Rina',
        email: 'rina@example.com',
      });
      expect(result.merchant).not.toHaveProperty('passwordHash');
    });

    it('rejects a wrong password with the generic message', async () => {
      merchants.findByEmail.mockResolvedValue(row());
      await expect(
        service.login({ email: 'rina@example.com', password: 'nope-nope' }),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
    });

    it('rejects an unknown email with the same generic message', async () => {
      merchants.findByEmail.mockResolvedValue(undefined);
      await expect(
        service.login({ email: 'ghost@example.com', password: 'whatever1' }),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });
  });
});
