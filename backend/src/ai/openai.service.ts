import { Injectable, Logger, NotImplementedException } from '@nestjs/common';
import OpenAI from 'openai';
import { z } from 'zod';
import { AppConfigService } from '../config/app-config.service';

export interface OpenAiMessage {
  role: 'user' | 'assistant';
  text: string;
}
/** A plain string is a single user message. */
export type OpenAiContents = string | OpenAiMessage[];

export interface GenerateTextInput {
  system: string;
  contents: OpenAiContents;
}

export interface GenerateJsonInput<T> extends GenerateTextInput {
  /** JSON schema sent to OpenAI (structured outputs) to shape the reply. */
  responseSchema: Record<string, unknown>;
  /** Validates the parsed reply; LLM output is never trusted as-is. */
  zodSchema: z.ZodType<T>;
}

export class OpenAiError extends Error {}
export class OpenAiTimeoutError extends OpenAiError {}

/** Max texts per embedContent request. */
export const EMBED_BATCH_SIZE = 100;
export const MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 500;

/** 429, 5xx, timeouts and network failures are worth retrying; other 4xx and bad output are not. */
export function isRetryableOpenAiError(err: unknown): boolean {
  if (err instanceof OpenAiTimeoutError) return true;
  if (err instanceof OpenAiError) return false;
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return status === 429 || status >= 500;
  // fetch() network failures surface as TypeError("fetch failed").
  return err instanceof TypeError;
}

/**
 * The only code that talks to OpenAI. Every call has a timeout, up to MAX_RETRIES
 * retries with exponential backoff, and logs model + duration (never the API key).
 */
@Injectable()
export class OpenAiService {
  private readonly logger = new Logger(OpenAiService.name);
  private client?: OpenAI;

  constructor(private readonly config: AppConfigService) {}

  async embedTexts(texts: string[]): Promise<number[][]> {
    const model = this.config.openaiEmbeddingModel;
    const dims = this.config.openaiEmbeddingDimensions;
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + EMBED_BATCH_SIZE);
      const res = await this.call('embed', model, (signal) =>
        this.getClient().embeddings.create(
          { model, input: batch, dimensions: dims },
          { signal },
        ),
      );
      const vectors = [...res.data]
        .sort((x, y) => x.index - y.index)
        .map((e) => e.embedding);
      if (
        vectors.length !== batch.length ||
        vectors.some((v) => v.length !== dims)
      ) {
        throw new OpenAiError(
          `Embedding response did not match request (${batch.length} x ${dims})`,
        );
      }
      out.push(...vectors);
    }
    return out;
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    const model = this.config.openaiChatModel;
    const res = await this.call('generateText', model, (signal) =>
      this.getClient().chat.completions.create(
        { model, messages: toMessages(input) },
        { signal },
      ),
    );
    const text = res.choices[0]?.message?.content;
    if (!text) throw new OpenAiError('OpenAI returned an empty reply');
    return text;
  }

  async generateJson<T>(input: GenerateJsonInput<T>): Promise<T> {
    const model = this.config.openaiChatModel;
    const res = await this.call('generateJson', model, (signal) =>
      this.getClient().chat.completions.create(
        {
          model,
          messages: toMessages(input),
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'reply',
              strict: true,
              schema: input.responseSchema,
            },
          },
        },
        { signal },
      ),
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.choices[0]?.message?.content ?? '');
    } catch {
      throw new OpenAiError('OpenAI returned invalid JSON');
    }
    const checked = input.zodSchema.safeParse(parsed);
    if (!checked.success) {
      throw new OpenAiError(
        `OpenAI JSON failed validation: ${checked.error.message}`,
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

  protected getClient(): OpenAI {
    const apiKey = this.config.openaiApiKey;
    if (!apiKey) throw new OpenAiError('OPENAI_API_KEY is not set');
    // The SDK's own retries are off: call() owns retry + timeout.
    this.client ??= new OpenAI({ apiKey, maxRetries: 0 });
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
    const timeoutMs = this.config.openaiTimeoutMs;
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(
              new OpenAiTimeoutError(`OpenAI timed out after ${timeoutMs} ms`),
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
        if (attempt >= MAX_RETRIES || !isRetryableOpenAiError(err)) {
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

function toMessages(input: GenerateTextInput) {
  const turns =
    typeof input.contents === 'string'
      ? [{ role: 'user' as const, content: input.contents }]
      : input.contents.map((m) => ({ role: m.role, content: m.text }));
  return [{ role: 'system' as const, content: input.system }, ...turns];
}
