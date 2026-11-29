import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { chatTurnJsonSchema, chatTurnSchema } from '../ai/chat-turn.schema';
import { OpenAiMessage, OpenAiService } from '../ai/openai.service';
import {
  buildSystemPrompt,
  FALLBACK_REPLY,
  wrapCustomerText,
} from '../ai/prompts';
import type { ChatTurn } from '../ai/chat-turn.schema';
import { Database, DRIZZLE } from '../db/db.module';
import { StorageService } from '../storage/storage.service';
import { conversations, customers, messages, stores } from '../db/schema';
import {
  draftProductId,
  FlowState,
  OrderFlowService,
  readDraft,
} from './order-flow.service';
import { RetrievalService, SearchResult } from './retrieval.service';
import type {
  Channel,
  IncomingMessage,
  OutgoingReply,
  ReplyImage,
} from './types';

const HISTORY_LIMIT = 10;
const SEARCH_K = 5;
const CARRY_OVER_MAX = 3;
/** At most this many product photos go out with one reply (one per product). */
export const MAX_REPLY_IMAGES = 4;
/** Photos only accompany product talk, not every turn of collecting order details. */
const IMAGE_INTENTS = new Set<ChatTurn['intent']>(['browse', 'order']);
const NO_TEXT_REPLY =
  'Please send your question as text. / অনুগ্রহ করে লিখে জানান।';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly retrieval: RetrievalService,
    private readonly openai: OpenAiService,
    private readonly orderFlow: OrderFlowService,
    private readonly storage: StorageService,
  ) {}

  async handleIncomingMessage(msg: IncomingMessage): Promise<OutgoingReply> {
    const started = Date.now();
    const { storeId } = msg;
    const [store] = await this.db
      .select({
        name: stores.name,
        currency: stores.currency,
        botTone: stores.botTone,
        botPersona: stores.botPersona,
        shopInfo: stores.shopInfo,
      })
      .from(stores)
      .where(eq(stores.id, storeId));
    if (!store) throw new Error('Store not found');

    const text = msg.text?.trim() ?? '';
    const { conversation, customer } = await this.openConversation(msg);
    await this.saveMessage(
      storeId,
      conversation.id,
      'customer',
      text || '[image]',
    );
    // Image messages are handled in a later part.
    if (!text) return this.saveReply(storeId, conversation.id, NO_TEXT_REPLY);

    try {
      const history = await this.loadHistory(storeId, conversation.id);

      // Fresh search, plus products from earlier turns so "eta L size e ase?" has context.
      const retrievalStart = Date.now();
      // The catalog overview answers "what do you sell?"-type questions.
      const [found, catalog] = await Promise.all([
        this.retrieval.searchProducts(storeId, text, { k: SEARCH_K }),
        this.retrieval.catalogOverview(storeId),
      ]);
      const foundIds = new Set(found.map((p) => p.id));
      const carried = await this.retrieval.getProductsByIds(
        storeId,
        readLastProductIds(conversation.stateData)
          .filter((id) => !foundIds.has(id))
          .slice(0, CARRY_OVER_MAX),
      );
      // A product being ordered must stay in PRODUCT DATA even if this message ("yes",
      // a phone number) doesn't match it.
      const seen = new Set([...foundIds, ...carried.map((p) => p.id)]);
      const draftId = draftProductId(conversation.stateData);
      const draftProduct =
        draftId && !seen.has(draftId)
          ? await this.retrieval.getProductsByIds(storeId, [draftId])
          : [];
      const retrieved = [...found, ...carried, ...draftProduct];
      const retrievalMs = Date.now() - retrievalStart;

      // Keep the old context when this message matched nothing.
      const stateData =
        found.length > 0
          ? {
              ...conversation.stateData,
              lastProductIds: found.map((p) => p.id),
            }
          : conversation.stateData;
      const flowState = conversation.state as FlowState;

      const llmStart = Date.now();
      const flowInfo = await this.orderFlow.promptInfo({
        storeId,
        currency: store.currency,
        customer,
        state: flowState,
        stateData,
      });
      const turn = await this.openai.generateJson({
        system: buildSystemPrompt(
          store,
          { matching: found, earlier: [...carried, ...draftProduct], catalog },
          flowInfo,
        ),
        contents: toChatMessages(history),
        responseSchema: chatTurnJsonSchema,
        zodSchema: chatTurnSchema,
      });
      const outcome = await this.orderFlow.applyTurn(
        {
          storeId,
          currency: store.currency,
          customer,
          conversationId: conversation.id,
          state: flowState,
          stateData,
          allowedProductIds: new Set(retrieved.map((p) => p.id)),
          recentCustomerTexts: history
            .filter((m) => m.role === 'customer')
            .map((m) => m.content)
            .slice(-3),
        },
        turn,
      );
      const reply = outcome.reply;
      const images = IMAGE_INTENTS.has(turn.intent)
        ? await this.replyImages(storeId, retrieved, turn)
        : [];
      const timings = {
        retrievalMs,
        llmMs: Date.now() - llmStart,
        totalMs: Date.now() - started,
      };

      const debug = {
        retrieved: [
          ...found.map((p) => ({
            id: p.id,
            name: p.name,
            similarity: p.similarity,
          })),
          ...[...carried, ...draftProduct].map((p) => ({
            id: p.id,
            name: p.name,
            similarity: null,
          })),
        ],
        timings,
        intent: turn.intent,
        state: outcome.state,
      };
      await this.saveMessage(storeId, conversation.id, 'assistant', reply, {
        retrievedProductIds: debug.retrieved.map((r) => r.id),
        similarities: debug.retrieved.map((r) => r.similarity),
        timings,
        intent: turn.intent,
        state: outcome.state,
        ...(outcome.orderNumber && { orderNumber: outcome.orderNumber }),
        ...(images.length > 0 && {
          images: images.map(({ productId, productName, url }) => ({
            productId,
            productName,
            url,
          })),
        }),
      });
      return { text: reply, images, debug };
    } catch (err) {
      this.logger.error(
        `Reply failed (store=${storeId}, conversation=${conversation.id}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return this.saveReply(storeId, conversation.id, FALLBACK_REPLY, {
        fallback: true,
      });
    }
  }

  /**
   * Photos for the products this reply talks about. Candidates are only the products
   * retrieved from the DB for this message (the allowed set): the ones the model listed
   * in productIds, plus any whose name appears in the reply text. Ids the model made up
   * are ignored because they are not in `retrieved`.
   */
  private async replyImages(
    storeId: string,
    retrieved: SearchResult[],
    turn: ChatTurn,
  ): Promise<ReplyImage[]> {
    const referenced = new Set(turn.productIds);
    const replyText = turn.reply.toLowerCase();
    const mentioned = retrieved.filter(
      (p) => referenced.has(p.id) || replyText.includes(p.name.toLowerCase()),
    );
    if (mentioned.length === 0) return [];

    const keys = await this.retrieval.getPrimaryImageKeys(
      storeId,
      mentioned.map((p) => p.id),
    );
    const out: ReplyImage[] = [];
    for (const p of mentioned) {
      const key = keys.get(p.id);
      if (key) {
        out.push({
          productId: p.id,
          productName: p.name,
          url: this.storage.publicUrl(key),
          storageKey: key,
        });
      } else if (p.imageUrl) {
        // A merchant-entered external image URL.
        out.push({ productId: p.id, productName: p.name, url: p.imageUrl });
      }
      if (out.length >= MAX_REPLY_IMAGES) break;
    }
    return out;
  }

  /** Messages of a channel user's most recent conversation, oldest first. */
  async getHistory(
    storeId: string,
    channel: Channel,
    channelUserId: string,
    limit = 100,
  ) {
    const [customer] = await this.db
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.storeId, storeId),
          eq(customers.channel, channel),
          eq(customers.channelUserId, channelUserId),
        ),
      );
    if (!customer) return [];
    const [conversation] = await this.latestConversation(storeId, customer.id);
    if (!conversation) return [];
    const rows = await this.db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        metadata: messages.metadata,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(
        and(
          eq(messages.storeId, storeId),
          eq(messages.conversationId, conversation.id),
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(limit);
    return rows.reverse();
  }

  /** The latest conversation's state and order draft (with product name), for the playground. */
  async getDraft(storeId: string, channel: Channel, channelUserId: string) {
    const [customer] = await this.db
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.storeId, storeId),
          eq(customers.channel, channel),
          eq(customers.channelUserId, channelUserId),
        ),
      );
    if (!customer) return null;
    const [conversation] = await this.latestConversation(storeId, customer.id);
    if (!conversation) return null;
    const draft = readDraft(conversation.stateData);
    if (Object.keys(draft).length === 0) return null;
    const [product] = draft.productId
      ? await this.retrieval.getProductsByIds(storeId, [draft.productId])
      : [];
    return {
      state: conversation.state,
      product_name: product?.name ?? null,
      quantity: draft.quantity ?? null,
      size: draft.size ?? null,
      color: draft.color ?? null,
      customer_name: draft.customerName ?? null,
      phone: draft.phone ?? null,
      address: draft.address ?? null,
    };
  }

  private latestConversation(storeId: string, customerId: string) {
    return this.db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.storeId, storeId),
          eq(conversations.customerId, customerId),
        ),
      )
      .orderBy(desc(conversations.createdAt))
      .limit(1);
  }

  /** Upserts the customer and returns their latest conversation (creating one if none). */
  private async openConversation(msg: IncomingMessage) {
    const [customer] = await this.db
      .insert(customers)
      .values({
        storeId: msg.storeId,
        channel: msg.channel,
        channelUserId: msg.channelUserId,
        displayName: msg.displayName,
      })
      .onConflictDoUpdate({
        target: [customers.storeId, customers.channel, customers.channelUserId],
        // Keep the old name if this message doesn't carry one.
        set: {
          displayName: sql`coalesce(excluded.display_name, ${customers.displayName})`,
        },
      })
      .returning();

    const [existing] = await this.latestConversation(msg.storeId, customer.id);
    if (existing) return { conversation: existing, customer };
    const [created] = await this.db
      .insert(conversations)
      .values({
        storeId: msg.storeId,
        customerId: customer.id,
        channel: msg.channel,
      })
      .returning();
    return { conversation: created, customer };
  }

  private async saveMessage(
    storeId: string,
    conversationId: string,
    role: 'customer' | 'assistant',
    content: string,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.db
      .insert(messages)
      .values({ storeId, conversationId, role, content, metadata });
    await this.db
      .update(conversations)
      .set({ lastMessageAt: new Date() })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.storeId, storeId),
        ),
      );
  }

  private async saveReply(
    storeId: string,
    conversationId: string,
    text: string,
    metadata?: Record<string, unknown>,
  ): Promise<OutgoingReply> {
    await this.saveMessage(
      storeId,
      conversationId,
      'assistant',
      text,
      metadata,
    );
    return { text };
  }

  /** Last N messages, oldest first. */
  private async loadHistory(storeId: string, conversationId: string) {
    const rows = await this.db
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(
        and(
          eq(messages.storeId, storeId),
          eq(messages.conversationId, conversationId),
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(HISTORY_LIMIT);
    return rows.reverse();
  }
}

function readLastProductIds(stateData: Record<string, unknown>): string[] {
  const v = stateData.lastProductIds;
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string')
    : [];
}

/**
 * Customer turns are wrapped in tags; assistant turns stay as they are. Keep the
 * conversation to start with a user turn, so a leading assistant turn (cut off by the
 * history limit) is dropped.
 */
function toChatMessages(
  history: { role: 'customer' | 'assistant'; content: string }[],
): OpenAiMessage[] {
  const out: OpenAiMessage[] = history.map((m) =>
    m.role === 'customer'
      ? { role: 'user', text: wrapCustomerText(m.content) }
      : { role: 'assistant', text: m.content },
  );
  while (out.length > 0 && out[0].role === 'assistant') out.shift();
  return out;
}
