import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, SQL, sql } from 'drizzle-orm';
import { Database, DRIZZLE } from '../../db/db.module';
import { conversations, customers, messages, products } from '../../db/schema';
import type { ListConversationsQueryDto } from './dto/conversation.dto';

const PREVIEW_CHARS = 120;

@Injectable()
export class ConversationsService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Newest activity first. Every subquery is filtered by store_id too. */
  async list(storeId: string, query: ListConversationsQueryDto) {
    const { page, pageSize, channel } = query;
    const filters: (SQL | undefined)[] = [eq(conversations.storeId, storeId)];
    if (channel) filters.push(eq(conversations.channel, channel));
    const where = and(...filters);

    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: conversations.id,
          channel: conversations.channel,
          state: conversations.state,
          lastMessageAt: conversations.lastMessageAt,
          createdAt: conversations.createdAt,
          customerId: customers.id,
          displayName: customers.displayName,
          channelUserId: customers.channelUserId,
          messageCount: sql<number>`(select count(*)::int from ${messages} m
            where m.conversation_id = ${conversations.id} and m.store_id = ${storeId})`,
          lastMessage: sql<
            string | null
          >`(select left(m.content, ${PREVIEW_CHARS}) from ${messages} m
            where m.conversation_id = ${conversations.id} and m.store_id = ${storeId}
            order by m.created_at desc, m.id desc limit 1)`,
        })
        .from(conversations)
        .innerJoin(
          customers,
          and(
            eq(customers.id, conversations.customerId),
            eq(customers.storeId, storeId),
          ),
        )
        .where(where)
        .orderBy(
          sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt}) desc`,
          desc(conversations.id),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(conversations)
        .where(where),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.id,
        channel: r.channel,
        state: r.state,
        customer: {
          id: r.customerId,
          display_name: r.displayName ?? null,
          channel_user_id: r.channelUserId,
        },
        last_message: r.lastMessage,
        last_message_at: r.lastMessageAt ?? r.createdAt,
        message_count: r.messageCount,
      })),
      total,
      page,
      pageSize,
    };
  }

  async messages(storeId: string, conversationId: string) {
    const [conversation] = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.storeId, storeId),
        ),
      );
    if (!conversation) throw new NotFoundException('Conversation not found');
    const rows = await this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.storeId, storeId),
          eq(messages.conversationId, conversationId),
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id));

    // Stored metadata keeps ids and similarities in parallel arrays; join them with names.
    const ids = [
      ...new Set(rows.flatMap((m) => readIds(m.metadata?.retrievedProductIds))),
    ];
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const found = await this.db
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(and(eq(products.storeId, storeId), inArray(products.id, ids)));
      for (const p of found) names.set(p.id, p.name);
    }

    return {
      items: rows.map((m) => {
        const meta = m.metadata ?? null;
        const sims = Array.isArray(meta?.similarities) ? meta.similarities : [];
        return {
          id: m.id,
          role: m.role,
          content: m.content,
          created_at: m.createdAt,
          metadata: meta && {
            retrieved: readIds(meta.retrievedProductIds).map((id, i) => ({
              id,
              name: names.get(id) ?? null,
              similarity: typeof sims[i] === 'number' ? sims[i] : null,
            })),
            timings: meta.timings ?? null,
            intent: meta.intent ?? null,
            state: meta.state ?? null,
            order_number: meta.orderNumber ?? null,
            images: readImages(meta.images),
          },
        };
      }),
    };
  }
}

const readIds = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Product photos the bot sent with a reply, as saved in message metadata. */
function readImages(
  v: unknown,
): { product_id: string; product_name: string; url: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((i: Record<string, unknown>) =>
    i &&
    typeof i.productId === 'string' &&
    typeof i.productName === 'string' &&
    typeof i.url === 'string'
      ? [{ product_id: i.productId, product_name: i.productName, url: i.url }]
      : [],
  );
}
