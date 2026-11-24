import type OpenAI from 'openai';
import { z } from 'zod';
import type { AppConfigService } from '../config/app-config.service';
import {
  EMBED_BATCH_SIZE,
  OpenAiError,
  OpenAiService,
  MAX_RETRIES,
} from './openai.service';

class ApiError extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

const config = {
  openaiTimeoutMs: 200,
  openaiChatModel: 'chat-model',
  openaiEmbeddingModel: 'embed-model',
  openaiEmbeddingDimensions: 4,
  openaiApiKey: 'test-key',
} as AppConfigService;

/** OpenAiService with a fake SDK client and no real backoff sleeping. */
class TestOpenAI extends OpenAiService {
  sleeps: number[] = [];
  embeddingsCreate = jest.fn();
  chatCreate = jest.fn();

  protected getClient(): OpenAI {
    return {
      embeddings: { create: this.embeddingsCreate },
      chat: { completions: { create: this.chatCreate } },
    } as unknown as OpenAI;
  }

  protected sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }
}

const embedOk = (n: number) => ({
  data: Array.from({ length: n }, (_, index) => ({
    index,
    embedding: [1, 2, 3, 4],
  })),
});
const chatOk = (content: string) => ({
  choices: [{ message: { content } }],
});

describe('OpenAiService', () => {
  let openai: TestOpenAI;
  beforeEach(() => {
    openai = new TestOpenAI(config);
  });

  describe('retries', () => {
    it('retries on 429 and succeeds, with exponential backoff', async () => {
      openai.embeddingsCreate
        .mockRejectedValueOnce(new ApiError(429))
        .mockRejectedValueOnce(new ApiError(503))
        .mockResolvedValueOnce(embedOk(1));

      await expect(openai.embedTexts(['a'])).resolves.toEqual([[1, 2, 3, 4]]);
      expect(openai.embeddingsCreate).toHaveBeenCalledTimes(3);
      expect(openai.sleeps).toEqual([500, 1000]);
    });

    it('gives up after 2 retries (3 attempts) on persistent 429', async () => {
      openai.embeddingsCreate.mockRejectedValue(new ApiError(429));

      await expect(openai.embedTexts(['a'])).rejects.toMatchObject({
        status: 429,
      });
      expect(openai.embeddingsCreate).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    });

    it('does not retry other 4xx errors', async () => {
      openai.embeddingsCreate.mockRejectedValue(new ApiError(400));

      await expect(openai.embedTexts(['a'])).rejects.toMatchObject({
        status: 400,
      });
      expect(openai.embeddingsCreate).toHaveBeenCalledTimes(1);
    });

    it('treats a timeout as retryable', async () => {
      openai.embeddingsCreate
        .mockImplementationOnce(() => new Promise(() => undefined)) // hangs
        .mockResolvedValueOnce(embedOk(1));

      await expect(openai.embedTexts(['a'])).resolves.toHaveLength(1);
      expect(openai.embeddingsCreate).toHaveBeenCalledTimes(2);
    });
  });

  describe('embedTexts', () => {
    it('batches up to 100 texts per request', async () => {
      openai.embeddingsCreate.mockImplementation(
        ({ input }: { input: string[] }) =>
          Promise.resolve(embedOk(input.length)),
      );
      const texts = Array.from(
        { length: EMBED_BATCH_SIZE + 1 },
        (_, i) => `t${i}`,
      );

      const out = await openai.embedTexts(texts);

      expect(out).toHaveLength(EMBED_BATCH_SIZE + 1);
      expect(openai.embeddingsCreate).toHaveBeenCalledTimes(2);
      expect(openai.embeddingsCreate.mock.calls[0][0]).toMatchObject({
        model: 'embed-model',
        dimensions: 4,
      });
    });

    it('rejects a response with the wrong dimensions', async () => {
      openai.embeddingsCreate.mockResolvedValue({
        data: [{ index: 0, embedding: [1] }],
      });
      await expect(openai.embedTexts(['a'])).rejects.toBeInstanceOf(
        OpenAiError,
      );
    });
  });

  describe('generate', () => {
    it('generateText returns the reply text', async () => {
      openai.chatCreate.mockResolvedValue(chatOk('hello'));
      await expect(
        openai.generateText({ system: 's', contents: 'hi' }),
      ).resolves.toBe('hello');
      expect(openai.chatCreate.mock.calls[0][0]).toMatchObject({
        model: 'chat-model',
        messages: [
          { role: 'system', content: 's' },
          { role: 'user', content: 'hi' },
        ],
      });
    });

    it('generateJson parses and validates with zod', async () => {
      openai.chatCreate.mockResolvedValue(chatOk('{"intent":"order"}'));
      await expect(
        openai.generateJson({
          system: 's',
          contents: [{ role: 'user', text: 'hi' }],
          responseSchema: { type: 'object' },
          zodSchema: z.object({ intent: z.string() }),
        }),
      ).resolves.toEqual({ intent: 'order' });
    });

    it('generateJson rejects JSON failing the zod schema, without retrying', async () => {
      openai.chatCreate.mockResolvedValue(chatOk('{"intent":1}'));
      await expect(
        openai.generateJson({
          system: 's',
          contents: 'hi',
          responseSchema: { type: 'object' },
          zodSchema: z.object({ intent: z.string() }),
        }),
      ).rejects.toBeInstanceOf(OpenAiError);
      expect(openai.chatCreate).toHaveBeenCalledTimes(1);
    });
  });

  it('fails clearly without an API key', async () => {
    const noKey = new OpenAiService({
      ...config,
      openaiApiKey: undefined,
    } as AppConfigService);
    await expect(
      noKey.generateText({ system: 's', contents: 'x' }),
    ).rejects.toThrow(/OPENAI_API_KEY/);
  });

  it('describeImage is not implemented yet', async () => {
    await expect(openai.describeImage()).rejects.toThrow(/Part 9/);
  });
});
