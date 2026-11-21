import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Database, DRIZZLE } from '../../db/db.module';
import { Merchant, merchants } from '../../db/schema';

/** The public shape of a merchant: never includes the password hash. */
export type MerchantProfile = Pick<Merchant, 'id' | 'name' | 'email'>;

export function toProfile(m: Merchant): MerchantProfile {
  return { id: m.id, name: m.name, email: m.email };
}

const PG_UNIQUE_VIOLATION = '23505';

@Injectable()
export class MerchantsService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Full row including passwordHash: for AuthService only, never return it from a controller. */
  async findByEmail(email: string): Promise<Merchant | undefined> {
    const [row] = await this.db
      .select()
      .from(merchants)
      .where(eq(merchants.email, email.toLowerCase()))
      .limit(1);
    return row;
  }

  async findById(id: string): Promise<MerchantProfile | undefined> {
    const [row] = await this.db
      .select({
        id: merchants.id,
        name: merchants.name,
        email: merchants.email,
      })
      .from(merchants)
      .where(eq(merchants.id, id))
      .limit(1);
    return row;
  }

  async create(input: {
    name: string;
    email: string;
    passwordHash: string;
  }): Promise<Merchant> {
    try {
      const [row] = await this.db
        .insert(merchants)
        .values({ ...input, email: input.email.toLowerCase() })
        .returning();
      return row;
    } catch (err) {
      // The unique index is the source of truth, so concurrent signups can't both succeed.
      if (isUniqueViolation(err)) {
        throw new ConflictException('Email is already registered');
      }
      throw err;
    }
  }
}

// Drizzle may wrap the pg error, so check both the error and its cause.
function isUniqueViolation(err: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | undefined)?.code;
  return (
    code(err) === PG_UNIQUE_VIOLATION ||
    code((err as { cause?: unknown } | undefined)?.cause) ===
      PG_UNIQUE_VIOLATION
  );
}
