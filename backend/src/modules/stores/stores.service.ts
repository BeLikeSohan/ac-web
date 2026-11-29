import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { isUniqueViolation } from '../../common/db-errors';
import { Database, DRIZZLE } from '../../db/db.module';
import {
  BotTone,
  conversations,
  customers,
  messages,
  orderItems,
  orders,
  products,
  Store,
  stores,
} from '../../db/schema';
import type { CreateStoreDto, UpdateStoreDto } from './dto/store.dto';

/** API shape of a store. The bot token is never exposed. */
export interface StoreView {
  id: string;
  name: string;
  slug: string;
  currency: string;
  bot_tone: BotTone;
  bot_persona: string | null;
  shop_info: string | null;
  telegram_connected: boolean;
  /** Without the leading @. */
  telegram_bot_username: string | null;
  created_at: Date;
  updated_at: Date;
}

export function toStoreView(s: Store): StoreView {
  return {
    id: s.id,
    name: s.name,
    slug: s.slug,
    currency: s.currency,
    bot_tone: s.botTone,
    bot_persona: s.botPersona,
    shop_info: s.shopInfo,
    telegram_connected: Boolean(s.telegramBotToken),
    telegram_bot_username: s.telegramBotToken ? s.telegramBotUsername : null,
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  };
}

export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '');
  // Names with no latin letters (e.g. Bangla) fall back to a generic base.
  return slug || 'store';
}

@Injectable()
export class StoresService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async create(merchantId: string, dto: CreateStoreDto): Promise<StoreView> {
    const base = slugify(dto.name);
    // The unique index decides: on a clash retry with a random suffix.
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug =
        attempt === 0 ? base : `${base}-${randomBytes(3).toString('hex')}`;
      try {
        const [row] = await this.db
          .insert(stores)
          .values({
            merchantId,
            name: dto.name,
            slug,
            ...(dto.currency && { currency: dto.currency }),
            ...(dto.bot_tone && { botTone: dto.bot_tone }),
            botPersona: dto.bot_persona || null,
            shopInfo: dto.shop_info || null,
          })
          .returning();
        return toStoreView(row);
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    throw new Error('Could not generate a unique store slug');
  }

  async list(merchantId: string): Promise<StoreView[]> {
    const rows = await this.db
      .select()
      .from(stores)
      .where(eq(stores.merchantId, merchantId))
      .orderBy(desc(stores.createdAt));
    return rows.map(toStoreView);
  }

  /** Tenant boundary: a store another merchant owns looks exactly like a missing one. */
  async findOwned(
    storeId: string,
    merchantId: string,
  ): Promise<StoreView | undefined> {
    const [row] = await this.db
      .select()
      .from(stores)
      .where(and(eq(stores.id, storeId), eq(stores.merchantId, merchantId)))
      .limit(1);
    return row && toStoreView(row);
  }

  async update(
    storeId: string,
    merchantId: string,
    dto: UpdateStoreDto,
  ): Promise<StoreView> {
    const [row] = await this.db
      .update(stores)
      .set({
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(dto.bot_tone !== undefined && { botTone: dto.bot_tone }),
        ...(dto.bot_persona !== undefined && {
          botPersona: dto.bot_persona || null,
        }),
        ...(dto.shop_info !== undefined && {
          shopInfo: dto.shop_info || null,
        }),
        updatedAt: new Date(),
      })
      .where(and(eq(stores.id, storeId), eq(stores.merchantId, merchantId)))
      .returning();
    if (!row) throw new NotFoundException('Store not found');
    return toStoreView(row);
  }

  /** Deletes the store and everything it owns (schema FKs don't cascade). */
  async remove(storeId: string, merchantId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [owned] = await tx
        .select({ id: stores.id })
        .from(stores)
        .where(and(eq(stores.id, storeId), eq(stores.merchantId, merchantId)))
        .for('update');
      if (!owned) throw new NotFoundException('Store not found');

      const storeOrders = tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.storeId, storeId));
      await tx
        .delete(orderItems)
        .where(inArray(orderItems.orderId, storeOrders));
      await tx.delete(orders).where(eq(orders.storeId, storeId));
      await tx.delete(messages).where(eq(messages.storeId, storeId));
      await tx.delete(conversations).where(eq(conversations.storeId, storeId));
      await tx.delete(customers).where(eq(customers.storeId, storeId));
      await tx.delete(products).where(eq(products.storeId, storeId));
      await tx.delete(stores).where(eq(stores.id, storeId));
    });
  }
}
