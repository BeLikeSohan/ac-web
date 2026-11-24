import { createHash } from 'crypto';
import { NotImplementedException } from '@nestjs/common';
import type {
  EmbeddingTaskType,
  GenerateJsonInput,
  GenerateTextInput,
} from '../../src/ai/gemini.service';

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

/**
 * Drop-in for GeminiService via overrideProvider(GeminiService).useValue(new FakeGeminiService()).
 * Never touches the network.
 */
export class FakeGeminiService {
  /** When set, embedTexts rejects with it (simulates an outage). */
  embedError: Error | null = null;
  readonly embedCalls: { texts: string[]; taskType: EmbeddingTaskType }[] = [];
  /** When set, generateText rejects with it (simulates an outage). */
  textError: Error | null = null;
  readonly textCalls: GenerateTextInput[] = [];
  textReply = 'fake reply';
  jsonReply: unknown = {};

  embedTexts(
    texts: string[],
    taskType: EmbeddingTaskType,
  ): Promise<number[][]> {
    this.embedCalls.push({ texts, taskType });
    if (this.embedError) return Promise.reject(this.embedError);
    return Promise.resolve(texts.map((t) => fakeEmbedding(t)));
  }

  generateText(input: GenerateTextInput): Promise<string> {
    this.textCalls.push(input);
    if (this.textError) return Promise.reject(this.textError);
    return Promise.resolve(this.textReply);
  }

  generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    return Promise.resolve(input.zodSchema.parse(this.jsonReply));
  }

  describeImage(): Promise<never> {
    return Promise.reject(new NotImplementedException());
  }

  reset(): void {
    this.embedError = null;
    this.textError = null;
    this.embedCalls.length = 0;
    this.textCalls.length = 0;
  }
}
