import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { FALLBACK_REPLY } from '../../ai/prompts';
import { Database, DRIZZLE } from '../../db/db.module';
import { MAX_RANGE_DAYS } from './dto/analytics.dto';

export const ANALYTICS_TZ = 'Asia/Dhaka';
export const LOW_STOCK_THRESHOLD = 5;
const DEFAULT_RANGE_DAYS = 30;
const TOP_PRODUCTS = 5;
const LOW_STOCK_LIST_LIMIT = 20;
const DAY_MS = 86_400_000;

const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** Today's calendar date in Asia/Dhaka (en-CA formats as YYYY-MM-DD). */
const todayInDhaka = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: ANALYTICS_TZ }).format(
    new Date(),
  );

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const round = (n: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/**
 * Read-only aggregates for the merchant Overview page. Every query filters by
 * store_id. Day boundaries are Asia/Dhaka (UTC+6, no DST).
 */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async summary(storeId: string, query: { from?: string; to?: string }) {
    const to = query.to ?? todayInDhaka();
    const from = query.from ?? addDays(to, -(DEFAULT_RANGE_DAYS - 1));
    if (from > to)
      throw new BadRequestException('"from" must not be after "to"');
    if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `Range is limited to ${MAX_RANGE_DAYS} days`,
      );
    }
    // [start, end) as instants.
    const start = sql`(${from}::date::timestamp at time zone ${ANALYTICS_TZ})`;
    const end = sql`(${addDays(to, 1)}::date::timestamp at time zone ${ANALYTICS_TZ})`;

    const [sales, inventory, bot] = await Promise.all([
      this.sales(storeId, from, to, start, end),
      this.inventory(storeId),
      this.bot(storeId, start, end),
    ]);
    return { from, to, timezone: ANALYTICS_TZ, sales, inventory, bot };
  }

  /** Cancelled orders are excluded from every sales number. */
  private async sales(
    storeId: string,
    from: string,
    to: string,
    start: ReturnType<typeof sql>,
    end: ReturnType<typeof sql>,
  ) {
    const inRange = sql`o.store_id = ${storeId} and o.status <> 'cancelled'
      and o.created_at >= ${start} and o.created_at < ${end}`;

    const [totals, perDay, top] = await Promise.all([
      this.db.execute<{ orders: number; revenue: string }>(sql`
        select count(*)::int as orders, coalesce(sum(o.total_amount), 0) as revenue
        from orders o where ${inRange}`),
      this.db.execute<{ day: string; orders: number; revenue: string }>(sql`
        select to_char((o.created_at at time zone ${ANALYTICS_TZ})::date, 'YYYY-MM-DD') as day,
               count(*)::int as orders, sum(o.total_amount) as revenue
        from orders o where ${inRange} group by 1`),
      this.db.execute<{
        product_id: string;
        name: string;
        quantity: number;
        revenue: string;
      }>(sql`
        select i.product_id, (array_agg(i.product_name order by o.created_at desc))[1] as name,
               sum(i.quantity)::int as quantity, sum(i.unit_price * i.quantity) as revenue
        from order_items i join orders o on o.id = i.order_id
        where ${inRange}
        group by i.product_id
        order by sum(i.quantity) desc, sum(i.unit_price * i.quantity) desc, i.product_id
        limit ${TOP_PRODUCTS}`),
    ]);

    const totalOrders = num(totals.rows[0]?.orders);
    const revenue = num(totals.rows[0]?.revenue);

    const byDay = new Map(perDay.rows.map((r) => [r.day, r]));
    const ordersByDay: { date: string; orders: number; revenue: number }[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const row = byDay.get(d);
      ordersByDay.push({
        date: d,
        orders: num(row?.orders),
        revenue: num(row?.revenue),
      });
    }

    return {
      totalOrders,
      revenue,
      averageOrderValue: totalOrders ? round(revenue / totalOrders) : 0,
      ordersByDay,
      topProducts: top.rows.map((r) => ({
        productId: r.product_id,
        name: r.name,
        quantity: num(r.quantity),
        revenue: num(r.revenue),
      })),
    };
  }

  /** Active products only; a snapshot of now, independent of the date range. */
  private async inventory(storeId: string) {
    const [counts, low] = await Promise.all([
      this.db.execute<{ total: number; out: number }>(sql`
        select count(*)::int as total,
               (count(*) filter (where stock_quantity = 0))::int as out
        from products where store_id = ${storeId} and is_active`),
      this.db.execute<{
        id: string;
        name: string;
        sku: string;
        stock_quantity: number;
      }>(sql`
        select id, name, sku, stock_quantity from products
        where store_id = ${storeId} and is_active and stock_quantity <= ${LOW_STOCK_THRESHOLD}
        order by stock_quantity asc, name asc, id asc
        limit ${LOW_STOCK_LIST_LIMIT}`),
    ]);
    return {
      lowStock: low.rows.map((r) => ({
        productId: r.id,
        name: r.name,
        sku: r.sku,
        stockQuantity: num(r.stock_quantity),
      })),
      outOfStockCount: num(counts.rows[0]?.out),
      totalProducts: num(counts.rows[0]?.total),
    };
  }

  /**
   * Conversations are those created in range; one converts if it has a
   * non-cancelled order. Response times come from assistant messages in range
   * whose metadata carries a timing (fallback replies carry none).
   */
  private async bot(
    storeId: string,
    start: ReturnType<typeof sql>,
    end: ReturnType<typeof sql>,
  ) {
    const [conv, msgs] = await Promise.all([
      this.db.execute<{ conversations: number; converted: number }>(sql`
        select count(*)::int as conversations,
               (count(*) filter (where exists (
                  select 1 from orders o
                  where o.conversation_id = c.id and o.store_id = ${storeId}
                    and o.status <> 'cancelled')))::int as converted
        from conversations c
        where c.store_id = ${storeId} and c.created_at >= ${start} and c.created_at < ${end}`),
      this.db.execute<{
        customer_messages: number;
        replies: number;
        fallbacks: number;
        avg_ms: string | null;
        p95_ms: string | null;
      }>(sql`
        with m as (
          select role, content, metadata,
                 coalesce(metadata #>> '{timings,endToEndMs}', metadata ->> 'endToEndMs',
                          metadata #>> '{timings,totalMs}') as ms_text
          from messages
          where store_id = ${storeId} and created_at >= ${start} and created_at < ${end}
        ), t as (
          select ms_text::numeric as ms from m
          where role = 'assistant' and ms_text ~ '^[0-9]+(\\.[0-9]+)?$'
        )
        select
          (select count(*) from m where role = 'customer')::int as customer_messages,
          (select count(*) from m where role = 'assistant')::int as replies,
          (select count(*) from m where role = 'assistant'
             and (metadata ->> 'fallback' = 'true' or content = ${FALLBACK_REPLY}))::int as fallbacks,
          (select avg(ms) from t) as avg_ms,
          (select percentile_cont(0.95) within group (order by ms) from t) as p95_ms`),
    ]);

    const conversations = num(conv.rows[0]?.conversations);
    const converted = num(conv.rows[0]?.converted);
    const m = msgs.rows[0];
    const replies = num(m?.replies);
    const avg = numOrNull(m?.avg_ms);
    const p95 = numOrNull(m?.p95_ms);
    return {
      conversations,
      customerMessages: num(m?.customer_messages),
      conversionRate: conversations
        ? round(converted / conversations, 4)
        : null,
      avgResponseMs: avg === null ? null : Math.round(avg),
      p95ResponseMs: p95 === null ? null : Math.round(p95),
      fallbackRate: replies ? round(num(m?.fallbacks) / replies, 4) : null,
    };
  }
}
