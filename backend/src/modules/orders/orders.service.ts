import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, inArray, lt, SQL, sql } from 'drizzle-orm';
import { Database, DRIZZLE } from '../../db/db.module';
import {
  customers,
  Order,
  OrderItem,
  orderItems,
  orders,
  products,
  stores,
} from '../../db/schema';
import type { ListOrdersQueryDto } from './dto/order.dto';

export class OutOfStockError extends Error {
  constructor(
    readonly productId: string,
    readonly available: number,
  ) {
    super(`Product ${productId} is unavailable or has too little stock`);
  }
}

export interface PlaceOrderInput {
  customerId: string;
  conversationId?: string | null;
  productId: string;
  quantity: number;
  size?: string | null;
  color?: string | null;
  customerName: string;
  phone: string;
  address: string;
}

export type OrderStatus = Order['status'];

/** confirmed -> shipped -> delivered; confirmed | shipped -> cancelled. */
export const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: [],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export interface OrderItemView {
  id: string;
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  size: string | null;
  color: string | null;
}

export interface OrderView {
  id: string;
  order_number: number;
  status: OrderStatus;
  customer_id: string;
  customer_name: string;
  phone: string;
  delivery_address: string;
  total_amount: number;
  created_at: Date;
  updated_at: Date;
}

export interface OrderDetailView extends OrderView {
  conversation_id: string | null;
  items: OrderItemView[];
  customer: {
    id: string;
    channel: string;
    display_name: string | null;
    phone: string | null;
    address: string | null;
  } | null;
}

export interface PlacedOrder {
  order: Order;
  items: OrderItem[];
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

function toOrderView(o: Order): OrderView {
  return {
    id: o.id,
    order_number: o.orderNumber,
    status: o.status,
    customer_id: o.customerId,
    customer_name: o.customerName,
    phone: o.phone,
    delivery_address: o.deliveryAddress,
    total_amount: Number(o.totalAmount),
    created_at: o.createdAt,
    updated_at: o.updatedAt,
  };
}

function toItemView(i: OrderItem): OrderItemView {
  return {
    id: i.id,
    product_id: i.productId,
    product_name: i.productName,
    unit_price: Number(i.unitPrice),
    quantity: i.quantity,
    size: i.size,
    color: i.color,
  };
}

@Injectable()
export class OrdersService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * The only place an order is created. One transaction: lock the store row (so order
   * numbers are allocated one at a time), lock the product row, check stock, decrement,
   * insert. Throws OutOfStockError when the product is inactive, not in this store, or
   * has less stock than requested; nothing is written in that case.
   */
  async placeOrder(
    storeId: string,
    input: PlaceOrderInput,
  ): Promise<PlacedOrder> {
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: stores.id })
        .from(stores)
        .where(eq(stores.id, storeId))
        .for('update');

      const [product] = await tx
        .select({
          id: products.id,
          name: products.name,
          price: products.price,
          stock: products.stockQuantity,
          isActive: products.isActive,
        })
        .from(products)
        .where(
          and(eq(products.id, input.productId), eq(products.storeId, storeId)),
        )
        .for('update');
      if (!product || !product.isActive || product.stock < input.quantity) {
        throw new OutOfStockError(input.productId, product?.stock ?? 0);
      }

      await tx
        .update(products)
        .set({ stockQuantity: product.stock - input.quantity })
        .where(and(eq(products.id, product.id), eq(products.storeId, storeId)));

      const [{ next }] = await tx
        .select({
          next: sql<number>`coalesce(max(${orders.orderNumber}), 0) + 1`,
        })
        .from(orders)
        .where(eq(orders.storeId, storeId));

      const total = (Number(product.price) * input.quantity).toFixed(2);
      const [order] = await tx
        .insert(orders)
        .values({
          storeId,
          customerId: input.customerId,
          conversationId: input.conversationId ?? null,
          orderNumber: Number(next),
          status: 'confirmed',
          customerName: input.customerName,
          phone: input.phone,
          deliveryAddress: input.address,
          totalAmount: total,
        })
        .returning();
      const items = await tx
        .insert(orderItems)
        .values({
          orderId: order.id,
          productId: product.id,
          productName: product.name,
          unitPrice: product.price,
          quantity: input.quantity,
          size: input.size ?? null,
          color: input.color ?? null,
        })
        .returning();

      await tx
        .update(customers)
        .set({
          displayName: input.customerName,
          phone: input.phone,
          address: input.address,
        })
        .where(
          and(
            eq(customers.id, input.customerId),
            eq(customers.storeId, storeId),
          ),
        );
      return { order, items };
    });
  }

  /** The customer's most recent orders (this store only), newest first. */
  async recentForCustomer(
    storeId: string,
    customerId: string,
    limit = 3,
  ): Promise<(Order & { items: OrderItem[] })[]> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(
        and(eq(orders.storeId, storeId), eq(orders.customerId, customerId)),
      )
      .orderBy(desc(orders.orderNumber))
      .limit(limit);
    const out: (Order & { items: OrderItem[] })[] = [];
    for (const o of rows) {
      const items = await this.db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, o.id))
        .orderBy(asc(orderItems.createdAt));
      out.push({ ...o, items });
    }
    return out;
  }

  async list(storeId: string, query: ListOrdersQueryDto) {
    const { page, pageSize, status, from, to, q } = query;
    const filters: (SQL | undefined)[] = [eq(orders.storeId, storeId)];
    if (status) filters.push(eq(orders.status, status));
    if (from)
      filters.push(gte(orders.createdAt, new Date(`${from}T00:00:00Z`)));
    if (to) {
      // Inclusive: everything before the start of the next day.
      const end = new Date(`${to}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      filters.push(lt(orders.createdAt, end));
    }
    if (q) {
      // Short digit strings are order numbers; anything longer is a phone fragment.
      filters.push(
        /^\d{1,6}$/.test(q)
          ? eq(orders.orderNumber, Number(q))
          : ilike(orders.phone, `%${escapeLike(q)}%`),
      );
    }
    const where = and(...filters);
    const [rows, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(orders)
        .where(where)
        .orderBy(desc(orders.orderNumber))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(orders)
        .where(where),
    ]);
    // Items for the page's orders in one query (order ids are already store-scoped).
    const itemRows = rows.length
      ? await this.db
          .select()
          .from(orderItems)
          .where(
            inArray(
              orderItems.orderId,
              rows.map((o) => o.id),
            ),
          )
          .orderBy(asc(orderItems.createdAt))
      : [];
    return {
      items: rows.map((o) => ({
        ...toOrderView(o),
        items: itemRows.filter((i) => i.orderId === o.id).map(toItemView),
      })),
      total,
      page,
      pageSize,
    };
  }

  async get(storeId: string, orderId: string): Promise<OrderDetailView> {
    const [order] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.storeId, storeId)));
    if (!order) throw new NotFoundException('Order not found');
    const items = await this.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.createdAt));
    const [customer] = await this.db
      .select()
      .from(customers)
      .where(
        and(eq(customers.id, order.customerId), eq(customers.storeId, storeId)),
      );
    return {
      ...toOrderView(order),
      conversation_id: order.conversationId,
      items: items.map(toItemView),
      customer: customer
        ? {
            id: customer.id,
            channel: customer.channel,
            display_name: customer.displayName,
            phone: customer.phone,
            address: customer.address,
          }
        : null,
    };
  }

  /** Enforces ALLOWED_TRANSITIONS; cancelling puts the stock back, atomically. */
  async updateStatus(
    storeId: string,
    orderId: string,
    next: OrderStatus,
  ): Promise<OrderDetailView> {
    await this.db.transaction(async (tx) => {
      // The row lock makes a double cancel (or ship + cancel) race safe.
      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.storeId, storeId)))
        .for('update');
      if (!order) throw new NotFoundException('Order not found');
      if (!ALLOWED_TRANSITIONS[order.status].includes(next)) {
        throw new ConflictException(
          `Cannot change an order from ${order.status} to ${next}`,
        );
      }
      if (next === 'cancelled') {
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));
        for (const item of items) {
          await tx
            .update(products)
            .set({
              stockQuantity: sql`${products.stockQuantity} + ${item.quantity}`,
            })
            .where(
              and(
                eq(products.id, item.productId),
                eq(products.storeId, storeId),
              ),
            );
        }
      }
      await tx
        .update(orders)
        .set({ status: next })
        .where(and(eq(orders.id, order.id), eq(orders.storeId, storeId)));
    });
    return this.get(storeId, orderId);
  }
}
