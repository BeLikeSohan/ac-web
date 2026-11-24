import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { GeminiMessage, GeminiService } from '../ai/gemini.service';
import {
  buildSystemPrompt,
  FALLBACK_REPLY,
  wrapCustomerText,
} from '../ai/prompts';
import { Database, DRIZZLE } from '../db/db.module';
import { conversations, customers, messages, stores } from '../db/schema';
import { RetrievalService } from './retrieval.service';
import type { Channel, IncomingMessage, OutgoingReply } from './types';

const HISTORY_LIMIT = 10;
const SEARCH_K = 5;
const CARRY_OVER_MAX = 3;
const NO_TEXT_REPLY =
  'Please send your question as text. / অনুগ্রহ করে লিখে জানান।';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly retrieval: RetrievalService,
    private readonly gemini: GeminiService,
  ) {}

  async handleIncomingMessage(msg: IncomingMessage): Promise<OutgoingReply> {
    const started = Date.now();
    const { storeId } = msg;
    const [store] = await this.db
      .select({
        name: stores.name,
        currency: stores.currency,
        botPersona: stores.botPersona,
      })
      .from(stores)
      .where(eq(stores.id, storeId));
    if (!store) throw new Error('Store not found');

    const text = msg.text?.trim() ?? '';
    const conversation = await this.openConversation(msg);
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
      const found = await this.retrieval.searchProducts(storeId, text, {
        k: SEARCH_K,
      });
      const foundIds = new Set(found.map((p) => p.id));
      const carried = await this.retrieval.getProductsByIds(
        storeId,
        readLastProductIds(conversation.stateData)
          .filter((id) => !foundIds.has(id))
          .slice(0, CARRY_OVER_MAX),
      );
      const retrieved = [...found, ...carried];
      const retrievalMs = Date.now() - retrievalStart;

      // Keep the old context when this message matched nothing.
      if (found.length > 0) {
        await this.db
          .update(conversations)
          .set({
            stateData: {
              ...conversation.stateData,
              lastProductIds: found.map((p) => p.id),
            },
          })
          .where(
            and(
              eq(conversations.id, conversation.id),
              eq(conversations.storeId, storeId),
            ),
          );
      }

      const llmStart = Date.now();
      const reply = (
        await this.gemini.generateText({
          system: buildSystemPrompt(store, retrieved),
          contents: toGeminiContents(history),
        })
      ).trim();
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
          ...carried.map((p) => ({
            id: p.id,
            name: p.name,
            similarity: null,
          })),
        ],
        timings,
      };
      await this.saveMessage(storeId, conversation.id, 'assistant', reply, {
        retrievedProductIds: debug.retrieved.map((r) => r.id),
        similarities: debug.retrieved.map((r) => r.similarity),
        timings,
      });
      return { text: reply, debug };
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
      .returning({ id: customers.id });

    const [existing] = await this.latestConversation(msg.storeId, customer.id);
    if (existing) return existing;
    const [created] = await this.db
      .insert(conversations)
      .values({
        storeId: msg.storeId,
        customerId: customer.id,
        channel: msg.channel,
      })
      .returning();
    return created;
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
 * Customer turns are wrapped in tags; assistant turns stay as they are. Gemini needs the
 * conversation to start with a user turn, so a leading assistant turn (cut off by the
 * history limit) is dropped.
 */
function toGeminiContents(
  history: { role: 'customer' | 'assistant'; content: string }[],
): GeminiMessage[] {
  const out: GeminiMessage[] = history.map((m) =>
    m.role === 'customer'
      ? { role: 'user', text: wrapCustomerText(m.content) }
      : { role: 'model', text: m.content },
  );
  while (out.length > 0 && out[0].role === 'model') out.shift();
  return out;
}
