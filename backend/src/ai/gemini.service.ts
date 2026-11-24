import { Injectable, Logger, NotImplementedException } from '@nestjs/common';
import { type Content, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AppConfigService } from '../config/app-config.service';

export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

export interface GeminiMessage {
  role: 'user' | 'model';
  text: string;
}
/** A plain string is a single user message. */
export type GeminiContents = string | GeminiMessage[];

export interface GenerateTextInput {
  system: string;
  contents: GeminiContents;
}

export interface GenerateJsonInput<T> extends GenerateTextInput {
  /** JSON schema sent to Gemini to shape the reply. */
  responseSchema: Record<string, unknown>;
  /** Validates the parsed reply; LLM output is never trusted as-is. */
  zodSchema: z.ZodType<T>;
}

export class GeminiError extends Error {}
export class GeminiTimeoutError extends GeminiError {}

/** Max texts per embedContent request. */
export const EMBED_BATCH_SIZE = 100;
export const MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 500;

/** 429, 5xx, timeouts and network failures are worth retrying; other 4xx and bad output are not. */
export function isRetryableGeminiError(err: unknown): boolean {
  if (err instanceof GeminiTimeoutError) return true;
  if (err instanceof GeminiError) return false;
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status === 429 || status >= 500;
  // fetch() network failures surface as TypeError("fetch failed").
  return err instanceof TypeError;
}

/**
 * The only code that talks to Gemini. Every call has a timeout, up to MAX_RETRIES
 * retries with exponential backoff, and logs model + duration (never the API key).
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private client?: GoogleGenAI;

  constructor(private readonly config: AppConfigService) {}

  async embedTexts(
    texts: string[],
    taskType: EmbeddingTaskType,
  ): Promise<number[][]> {
    const model = this.config.geminiEmbeddingModel;
    const dims = this.config.geminiEmbeddingDimensions;
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      const res = await this.call('embed', model, (signal) =>
        this.getClient().models.embedContent({
          model,
          contents: batch,
          config: { taskType, outputDimensionality: dims, abortSignal: signal },
        }),
      );
      const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
      if (
        vectors.length !== batch.length ||
        vectors.some((v) => v.length !== dims)
      ) {
        throw new GeminiError(
          `Embedding response did not match request (${batch.length} x ${dims})`,
        );
      }
      out.push(...vectors);
    }
    return out;
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    const model = this.config.geminiChatModel;
    const res = await this.call('generateText', model, (signal) =>
      this.getClient().models.generateContent({
        model,
        contents: toContents(input.contents),
        config: this.generationConfig(input.system, signal),
      }),
    );
    if (!res.text) throw new GeminiError('Gemini returned an empty reply');
    return res.text;
  }

  async generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    const model = this.config.geminiChatModel;
    const res = await this.call('generateJson', model, (signal) =>
      this.getClient().models.generateContent({
        model,
        contents: toContents(input.contents),
        config: {
          ...this.generationConfig(input.system, signal),
          responseMimeType: 'application/json',
          responseJsonSchema: input.responseSchema,
        },
      }),
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.text ?? '');
    } catch {
      throw new GeminiError('Gemini returned invalid JSON');
    }
    const checked = input.zodSchema.safeParse(parsed);
    if (!checked.success) {
      throw new GeminiError(
        `Gemini JSON failed validation: ${checked.error.message}`,
      );
    }
    return checked.data;
  }

  /** Placeholder until Part 9 (image identification). */
  describeImage(): Promise<never> {
    return Promise.reject(
      new NotImplementedException('describeImage arrives in Part 9'),
    );
  }

  private generationConfig(system: string, signal: AbortSignal) {
    return {
      systemInstruction: system,
      abortSignal: signal,
      // Thinking costs seconds; chat replies must fit the 2.5 s target.
      thinkingConfig: { thinkingBudget: 0 },
    };
  }

  protected getClient(): GoogleGenAI {
    const apiKey = this.config.geminiApiKey;
    if (!apiKey) throw new GeminiError('GEMINI_API_KEY is not set');
    this.client ??= new GoogleGenAI({ apiKey });
    return this.client;
  }

  /** Overridable in tests so retries don't wait. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async call<T>(
    op: string,
    model: string,
    fn: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const timeoutMs = this.config.geminiTimeoutMs;
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(
              new GeminiTimeoutError(`Gemini timed out after ${timeoutMs} ms`),
            );
          }, timeoutMs);
        });
        // The async wrapper turns a synchronous throw (e.g. missing key) into a rejection.
        const result = await Promise.race([
          (async () => fn(controller.signal))(),
          timeout,
        ]);
        this.logger.log(`${op} model=${model} ms=${Date.now() - started}`);
        return result;
      } catch (err) {
        const ms = Date.now() - started;
        const reason = err instanceof Error ? err.message : String(err);
        if (attempt >= MAX_RETRIES || !isRetryableGeminiError(err)) {
          this.logger.warn(
            `${op} model=${model} failed after ${attempt + 1} attempt(s), ms=${ms}: ${reason}`,
          );
          throw err;
        }
        const delay = BACKOFF_BASE_MS * 2 ** attempt;
        this.logger.warn(
          `${op} model=${model} attempt ${attempt + 1} failed (${reason}); retrying in ${delay} ms`,
        );
        await this.sleep(delay);
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

function toContents(contents: GeminiContents): string | Content[] {
  if (typeof contents === 'string') return contents;
  return contents.map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
}
