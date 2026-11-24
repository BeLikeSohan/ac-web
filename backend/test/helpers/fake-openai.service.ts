import { createHash } from 'crypto';
import { NotImplementedException } from '@nestjs/common';
import type {
  GenerateJsonInput,
  GenerateTextInput,
} from '../../src/ai/openai.service';

export const FAKE_DIMS = 768;

/** Deterministic unit vector: identical text -> identical vector. */
export function fakeEmbedding(text: string, dims = FAKE_DIMS): number[] {
  const out: number[] = [];
  for (let block = 0; out.length < dims; block++) {
    const hash = createHash('sha256').update(`${block}:${text}`).digest();
    for (let i = 0; i + 1 < hash.length && out.length < dims; i += 2) {
      out.push(hash.readUInt16BE(i) / 32767.5 - 1);
    }
  }
  const norm = Math.sqrt(out.reduce((s, x) => s + x * x, 0)) || 1;
  return out.map((x) => x / norm);
}

/** A chat turn as the model would return it. */
export function turn(
  reply: string,
  intent: string,
  order: Partial<Record<string, string | number | null>> = {},
) {
  return {
    reply,
    intent,
    order: {
      productId: null,
      quantity: null,
      size: null,
      color: null,
      customerName: null,
      phone: null,
      address: null,
      ...order,
    },
  };
}

/**
 * Drop-in for OpenAiService via overrideProvider(OpenAiService).useValue(new FakeOpenAiService()).
 * Never touches the network.
 */
export class FakeOpenAiService {
  /** When set, embedTexts rejects with it (simulates an outage). */
  embedError: Error | null = null;
  readonly embedCalls: { texts: string[] }[] = [];
  /** When set, generateText rejects with it (simulates an outage). */
  textError: Error | null = null;
  readonly textCalls: GenerateTextInput[] = [];
  textReply = 'fake reply';
  /** Replies for generateJson, consumed in order; the last one repeats once the queue is empty. */
  jsonQueue: unknown[] = [turn('fake reply', 'browse')];
  jsonError: Error | null = null;
  readonly jsonCalls: GenerateJsonInput<unknown>[] = [];

  embedTexts(texts: string[]): Promise<number[][]> {
    this.embedCalls.push({ texts });
    if (this.embedError) return Promise.reject(this.embedError);
    return Promise.resolve(texts.map((t) => fakeEmbedding(t)));
  }

  generateText(input: GenerateTextInput): Promise<string> {
    this.textCalls.push(input);
    if (this.textError) return Promise.reject(this.textError);
    return Promise.resolve(this.textReply);
  }

  generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    this.jsonCalls.push(input as GenerateJsonInput<unknown>);
    if (this.jsonError) return Promise.reject(this.jsonError);
    const next =
      this.jsonQueue.length > 1 ? this.jsonQueue.shift() : this.jsonQueue[0];
    return Promise.resolve(input.zodSchema.parse(next));
  }

  /** A plain chat turn: just a reply, no order fields. */
  setReply(reply: string, intent = 'browse'): void {
    this.jsonQueue = [turn(reply, intent)];
  }

  describeImage(): Promise<never> {
    return Promise.reject(new NotImplementedException());
  }

  reset(): void {
    this.embedError = null;
    this.textError = null;
    this.jsonError = null;
    this.jsonQueue = [turn('fake reply', 'browse')];
    this.embedCalls.length = 0;
    this.textCalls.length = 0;
    this.jsonCalls.length = 0;
  }
}
