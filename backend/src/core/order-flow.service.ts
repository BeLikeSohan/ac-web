import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { ChatTurn, OrderFields } from '../ai/chat-turn.schema';
import { FALLBACK_REPLY, FlowPromptInfo } from '../ai/prompts';
import { Database, DRIZZLE } from '../db/db.module';
import { Customer, conversations, products } from '../db/schema';
import {
  OrdersService,
  OutOfStockError,
} from '../modules/orders/orders.service';
import {
  Alternative,
  detectLanguage,
  money,
  Rejection,
  strings,
} from './order-flow.i18n';
import { RetrievalService } from './retrieval.service';

export type FlowState = FlowPromptInfo['state'];

export const MAX_QUANTITY = 10;
export const MIN_ADDRESS_CHARS = 10;
const MAX_ALTERNATIVES = 3;

type ContactField = 'customerName' | 'phone' | 'address';

/** The order being collected; lives in conversations.state_data.draftOrder. */
export interface DraftOrder {
  productId?: string;
  quantity?: number;
  size?: string;
  color?: string;
  customerName?: string;
  phone?: string;
  address?: string;
  /** Pre-filled from the customer record, not yet confirmed by the customer. */
  unconfirmed?: ContactField[];
  /** The "are these details correct?" question was sent; the next turn answers it. */
  prefillAsked?: boolean;
}

export interface TurnContext {
  storeId: string;
  currency: string;
  customer: Customer;
  conversationId: string;
  state: FlowState;
  /** The whole state_data object (it also carries lastProductIds). */
  stateData: Record<string, unknown>;
  /** Product ids that were in PRODUCT DATA this turn; the model may only use these. */
  allowedProductIds: Set<string>;
  /** Oldest first. Used to pick the reply language of backend-written texts. */
  recentCustomerTexts: string[];
}

export interface FlowOutcome {
  reply: string;
  state: FlowState;
  orderNumber?: number;
}

interface ProductInfo {
  id: string;
  name: string;
  price: number;
  stock: number;
  isActive: boolean;
  attributes: Record<string, unknown> | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';
const BD_MOBILE = /^(?:\+?88)?01[3-9]\d{8}$/;

/** Bangladeshi mobile -> 01XXXXXXXXX, or null when it is not one. */
export function normalizePhone(raw: string): string | null {
  const s = raw
    .replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)))
    .replace(/[\s\-().]/g, '');
  return BD_MOBILE.test(s) ? s.slice(-11) : null;
}

function options(attrs: Record<string, unknown> | null, key: string) {
  const v = attrs?.[key];
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  return list.map(String).filter((x) => x.trim() !== '');
}

const clean = (v: string | null | undefined, max: number) => {
  const s = v?.trim().slice(0, max);
  return s ? s : undefined;
};

export function readDraft(stateData: Record<string, unknown>): DraftOrder {
  const d = stateData.draftOrder;
  return d && typeof d === 'object' ? { ...(d as DraftOrder) } : {};
}

export function draftProductId(
  stateData: Record<string, unknown>,
): string | undefined {
  return readDraft(stateData).productId;
}

/**
 * The order state machine. The model only proposes field values; everything here is
 * validated by backend code, and orders are created only through OrdersService.placeOrder.
 */
@Injectable()
export class OrderFlowService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly orders: OrdersService,
    private readonly retrieval: RetrievalService,
  ) {}

  /** What the model is told about the draft and the customer's recent orders. */
  async promptInfo(
    ctx: Pick<TurnContext, 'storeId' | 'currency' | 'customer' | 'state'> & {
      stateData: Record<string, unknown>;
    },
  ): Promise<FlowPromptInfo> {
    const recent = await this.orders.recentForCustomer(
      ctx.storeId,
      ctx.customer.id,
      3,
    );
    const recentOrders = recent.map((o) => {
      const items = o.items
        .map(
          (i) =>
            `${i.quantity} x ${i.productName}${i.size ? ` ${i.size}` : ''}${i.color ? ` ${i.color}` : ''}`,
        )
        .join(', ');
      return `- #${o.orderNumber} | status: ${o.status} | placed: ${o.createdAt.toISOString().slice(0, 10)} | items: ${items} | total: ${money(Number(o.totalAmount))} ${ctx.currency}`;
    });

    if (ctx.state === 'browsing') {
      return { state: ctx.state, draftLines: [], missing: [], recentOrders };
    }
    const draft = readDraft(ctx.stateData);
    const product = draft.productId
      ? await this.loadProduct(ctx.storeId, draft.productId)
      : null;
    const lines: string[] = [];
    if (product) lines.push(`product: ${product.name} (id ${product.id})`);
    if (draft.quantity) lines.push(`quantity: ${draft.quantity}`);
    if (draft.size) lines.push(`size: ${draft.size}`);
    if (draft.color) lines.push(`color: ${draft.color}`);
    if (draft.customerName) lines.push(`customer name: ${draft.customerName}`);
    // Phone and address are not sent to the model; it only needs to know they are set.
    if (draft.phone) lines.push('phone: provided');
    if (draft.address) lines.push('delivery address: provided');
    return {
      state: ctx.state,
      draftLines: lines,
      missing: missingFields(draft, product),
      recentOrders,
    };
  }

  /** Applies the model's turn to the conversation, persists the new state, returns the reply. */
  async applyTurn(ctx: TurnContext, turn: ChatTurn): Promise<FlowOutcome> {
    const t = strings(detectLanguage(ctx.recentCustomerTexts));
    const modelReply = turn.reply.trim() || FALLBACK_REPLY;
    let state = ctx.state;
    let draft = readDraft(ctx.stateData);

    if (turn.intent === 'cancel' && state !== 'browsing') {
      return this.save(ctx, 'browsing', undefined, modelReply);
    }
    if (state === 'browsing') {
      if (turn.intent !== 'order') {
        return this.save(ctx, 'browsing', undefined, modelReply);
      }
      draft = newDraft(ctx.customer);
      state = 'collecting_order';
    } else if (draft.prefillAsked) {
      // The customer has seen the "details correct?" question; anything they changed
      // is merged below, the rest counts as confirmed (the summary is the final check).
      draft = { ...draft, unconfirmed: [], prefillAsked: undefined };
    }

    const merged = await this.mergeFields(ctx, draft, turn.order);
    draft = merged.draft;
    if (merged.rejected.length > 0) {
      // The model wrote its reply before validation, so the backend explains instead.
      const msg = merged.rejected.map((r) => t.reject(r)).join('\n');
      return this.save(ctx, state, draft, msg);
    }

    let product = draft.productId
      ? await this.loadProduct(ctx.storeId, draft.productId)
      : null;
    if (draft.productId && (!product || !product.isActive)) {
      // Deactivated or deleted while the customer was ordering.
      draft = {
        ...draft,
        productId: undefined,
        size: undefined,
        color: undefined,
      };
      product = null;
      return this.save(
        ctx,
        'collecting_order',
        draft,
        t.reject({ field: 'productId' }),
      );
    }
    if (product && draft.quantity && product.stock < draft.quantity) {
      return this.outOfStock(ctx, draft, product);
    }

    const missing = missingFields(draft, product);
    const complete = missing.length === 0 && !draft.unconfirmed?.length;
    if (
      state === 'confirming_order' &&
      turn.intent === 'confirm' &&
      !merged.changed &&
      complete &&
      product
    ) {
      return this.place(ctx, draft, product, modelReply);
    }

    if (missing.length > 0) {
      return this.save(ctx, 'collecting_order', draft, modelReply);
    }
    if (draft.unconfirmed?.length) {
      draft = { ...draft, prefillAsked: true };
      const asked = draft;
      const details = (asked.unconfirmed ?? []).map((f) =>
        describeField(f, asked),
      );
      return this.save(ctx, 'collecting_order', asked, t.prefillAsk(details));
    }

    // Complete: the backend writes the summary from DB data. The model's own sentence is
    // kept only when it is not a question, so it can't contradict "Confirm? (yes/no)".
    const p = product as ProductInfo;
    const quantity = draft.quantity as number;
    const summary = t.summary({
      productName: p.name,
      size: draft.size ?? null,
      color: draft.color ?? null,
      quantity,
      unitPrice: p.price,
      total: p.price * quantity,
      currency: ctx.currency,
      customerName: draft.customerName as string,
      phone: draft.phone as string,
      address: draft.address as string,
    });
    const lead = modelReply.includes('?') ? '' : modelReply;
    const reply = [lead, summary, t.confirmQuestion]
      .filter(Boolean)
      .join('\n\n');
    return this.save(ctx, 'confirming_order', draft, reply);
  }

  /** Validates what the model extracted; invalid values are dropped and reported. */
  private async mergeFields(
    ctx: TurnContext,
    draft: DraftOrder,
    f: OrderFields,
  ): Promise<{ draft: DraftOrder; rejected: Rejection[]; changed: boolean }> {
    const next: DraftOrder = { ...draft };
    const rejected: Rejection[] = [];
    let changed = false;
    const set = <K extends keyof DraftOrder>(k: K, v: DraftOrder[K]) => {
      if (next[k] !== v) changed = true;
      next[k] = v;
    };
    const confirmed = (field: ContactField) => {
      next.unconfirmed = next.unconfirmed?.filter((x) => x !== field);
    };

    if (f.productId) {
      // Must have been offered in PRODUCT DATA this turn AND be an active product of this store.
      const p =
        UUID_RE.test(f.productId) && ctx.allowedProductIds.has(f.productId)
          ? await this.loadProduct(ctx.storeId, f.productId)
          : null;
      if (!p || !p.isActive) {
        rejected.push({ field: 'productId' });
      } else if (p.id !== next.productId) {
        set('productId', p.id);
        // Size and color belong to the previous product.
        next.size = undefined;
        next.color = undefined;
      }
    }
    const current = next.productId
      ? await this.loadProduct(ctx.storeId, next.productId)
      : null;

    if (f.quantity !== null) {
      if (
        Number.isInteger(f.quantity) &&
        f.quantity >= 1 &&
        f.quantity <= MAX_QUANTITY
      ) {
        set('quantity', f.quantity);
      } else {
        rejected.push({ field: 'quantity' });
      }
    }
    for (const [key, optKey] of [
      ['size', 'sizes'],
      ['color', 'colors'],
    ] as const) {
      const raw = clean(f[key], 40);
      const opts = current ? options(current.attributes, optKey) : [];
      // Without a product (or a variant list) there is nothing to check it against.
      if (!raw || opts.length === 0) continue;
      const match = opts.find((o) => o.toLowerCase() === raw.toLowerCase());
      if (match) set(key, match);
      else rejected.push({ field: key, options: opts });
    }

    const name = clean(f.customerName, 100);
    if (name) {
      set('customerName', name);
      confirmed('customerName');
    }
    if (clean(f.phone, 40)) {
      const phone = normalizePhone(f.phone as string);
      if (phone) {
        set('phone', phone);
        confirmed('phone');
      } else {
        rejected.push({ field: 'phone' });
      }
    }
    const address = clean(f.address, 300);
    if (address) {
      if (address.length >= MIN_ADDRESS_CHARS) {
        set('address', address);
        confirmed('address');
      } else {
        rejected.push({ field: 'address' });
      }
    }
    return { draft: next, rejected, changed };
  }

  /** The customer said yes to the summary: the only path that creates an order. */
  private async place(
    ctx: TurnContext,
    draft: DraftOrder,
    product: ProductInfo,
    modelReply: string,
  ): Promise<FlowOutcome> {
    const t = strings(detectLanguage(ctx.recentCustomerTexts));
    // Claim the confirmation atomically so a double "yes" can't place two orders.
    const claimed = await this.db
      .update(conversations)
      .set({ state: 'browsing' })
      .where(
        and(
          eq(conversations.id, ctx.conversationId),
          eq(conversations.storeId, ctx.storeId),
          eq(conversations.state, 'confirming_order'),
        ),
      )
      .returning({ id: conversations.id });
    if (claimed.length === 0) {
      return { reply: modelReply, state: 'browsing' };
    }

    try {
      const { order } = await this.orders.placeOrder(ctx.storeId, {
        customerId: ctx.customer.id,
        conversationId: ctx.conversationId,
        productId: product.id,
        quantity: draft.quantity as number,
        size: draft.size ?? null,
        color: draft.color ?? null,
        customerName: draft.customerName as string,
        phone: draft.phone as string,
        address: draft.address as string,
      });
      const outcome = await this.save(
        ctx,
        'browsing',
        undefined,
        t.orderPlaced(
          order.orderNumber,
          Number(order.totalAmount),
          ctx.currency,
        ),
      );
      return { ...outcome, orderNumber: order.orderNumber };
    } catch (err) {
      if (err instanceof OutOfStockError) {
        return this.outOfStock(ctx, draft, {
          ...product,
          stock: err.available,
        });
      }
      // Unexpected failure: put the conversation back so the customer can retry.
      await this.db
        .update(conversations)
        .set({ state: 'confirming_order' })
        .where(
          and(
            eq(conversations.id, ctx.conversationId),
            eq(conversations.storeId, ctx.storeId),
          ),
        );
      throw err;
    }
  }

  /** Apologise, suggest in-stock alternatives; the draft stays so the customer can switch. */
  private async outOfStock(
    ctx: TurnContext,
    draft: DraftOrder,
    product: ProductInfo,
  ): Promise<FlowOutcome> {
    const t = strings(detectLanguage(ctx.recentCustomerTexts));
    let alternatives: Alternative[] = [];
    try {
      const found = await this.retrieval.searchProducts(
        ctx.storeId,
        product.name,
        { k: MAX_ALTERNATIVES + 1, inStockOnly: true },
      );
      alternatives = found
        .filter((p) => p.id !== product.id && p.stockQuantity > 0)
        .slice(0, MAX_ALTERNATIVES)
        .map((p) => ({ name: p.name, price: p.price, stock: p.stockQuantity }));
    } catch {
      // Suggestions are optional; the apology still goes out.
    }
    // Some stock left: keep the product, ask for a smaller quantity. None: pick another product.
    const next: DraftOrder =
      product.stock > 0
        ? { ...draft, quantity: undefined }
        : { ...draft, productId: undefined, size: undefined, color: undefined };
    const reply = `${t.outOfStock(product.name, product.stock)}\n${t.alternatives(alternatives, ctx.currency)}`;
    return this.save(ctx, 'collecting_order', next, reply);
  }

  private async save(
    ctx: TurnContext,
    state: FlowState,
    draft: DraftOrder | undefined,
    reply: string,
  ): Promise<FlowOutcome> {
    const rest = { ...ctx.stateData };
    delete rest.draftOrder;
    const stateData = draft ? { ...rest, draftOrder: draft } : rest;
    await this.db
      .update(conversations)
      .set({ state, stateData })
      .where(
        and(
          eq(conversations.id, ctx.conversationId),
          eq(conversations.storeId, ctx.storeId),
        ),
      );
    return { reply, state };
  }

  private async loadProduct(
    storeId: string,
    productId: string,
  ): Promise<ProductInfo | null> {
    const [row] = await this.db
      .select({
        id: products.id,
        name: products.name,
        price: products.price,
        stock: products.stockQuantity,
        isActive: products.isActive,
        attributes: products.attributes,
      })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
    return row ? { ...row, price: Number(row.price) } : null;
  }
}

function newDraft(customer: Customer): DraftOrder {
  const draft: DraftOrder = {};
  const unconfirmed: ContactField[] = [];
  if (customer.displayName) {
    draft.customerName = customer.displayName;
    unconfirmed.push('customerName');
  }
  if (customer.phone) {
    draft.phone = customer.phone;
    unconfirmed.push('phone');
  }
  if (customer.address) {
    draft.address = customer.address;
    unconfirmed.push('address');
  }
  if (unconfirmed.length) draft.unconfirmed = unconfirmed;
  return draft;
}

function describeField(f: ContactField, d: DraftOrder): string {
  if (f === 'customerName') return `Name: ${d.customerName}`;
  if (f === 'phone') return `Phone: ${d.phone}`;
  return `Address: ${d.address}`;
}

/** Labels of required fields the draft still lacks (size/color only if the product has them). */
export function missingFields(
  draft: DraftOrder,
  product: Pick<ProductInfo, 'attributes'> | null,
): string[] {
  const out: string[] = [];
  if (!draft.productId) out.push('product');
  if (!draft.quantity) out.push('quantity');
  if (product && options(product.attributes, 'sizes').length && !draft.size) {
    out.push('size');
  }
  if (product && options(product.attributes, 'colors').length && !draft.color) {
    out.push('color');
  }
  if (!draft.customerName) out.push('customer name');
  if (!draft.phone) out.push('phone');
  if (!draft.address) out.push('delivery address');
  return out;
}
