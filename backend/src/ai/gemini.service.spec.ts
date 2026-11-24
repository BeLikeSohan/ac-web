import type { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { AppConfigService } from '../config/app-config.service';
import {
  EMBED_BATCH_SIZE,
  GeminiError,
  GeminiService,
  MAX_RETRIES,
} from './gemini.service';

class ApiError extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

const config = {
  geminiTimeoutMs: 200,
  geminiChatModel: 'chat-model',
  geminiEmbeddingModel: 'embed-model',
  geminiEmbeddingDimensions: 4,
  geminiApiKey: 'test-key',
} as AppConfigService;

/** GeminiService with a fake SDK client and no real backoff sleeping. */
class TestGemini extends GeminiService {
  sleeps: number[] = [];
  embedContent = jest.fn();
  generateContent = jest.fn();

  protected getClient(): GoogleGenAI {
    return {
      models: {
        embedContent: this.embedContent,
        generateContent: this.generateContent,
      },
    } as unknown as GoogleGenAI;
  }

  protected sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }
}

const embedOk = (n: number) => ({
  embeddings: Array.from({ length: n }, () => ({ values: [1, 2, 3, 4] })),
});

describe('GeminiService', () => {
  let gemini: TestGemini;
  beforeEach(() => {
    gemini = new TestGemini(config);
  });

  describe('retries', () => {
    it('retries on 429 and succeeds, with exponential backoff', async () => {
      gemini.embedContent
        .mockRejectedValueOnce(new ApiError(429))
        .mockRejectedValueOnce(new ApiError(503))
        .mockResolvedValueOnce(embedOk(1));

      await expect(
        gemini.embedTexts(['a'], 'RETRIEVAL_DOCUMENT'),
      ).resolves.toEqual([[1, 2, 3, 4]]);
      expect(gemini.embedContent).toHaveBeenCalledTimes(3);
      expect(gemini.sleeps).toEqual([500, 1000]);
    });

    it('gives up after 2 retries (3 attempts) on persistent 429', async () => {
      gemini.embedContent.mockRejectedValue(new ApiError(429));

      await expect(
        gemini.embedTexts(['a'], 'RETRIEVAL_DOCUMENT'),
      ).rejects.toMatchObject({ status: 429 });
      expect(gemini.embedContent).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    });

    it('does not retry other 4xx errors', async () => {
      gemini.embedContent.mockRejectedValue(new ApiError(400));

      await expect(
        gemini.embedTexts(['a'], 'RETRIEVAL_DOCUMENT'),
      ).rejects.toMatchObject({ status: 400 });
      expect(gemini.embedContent).toHaveBeenCalledTimes(1);
    });

    it('treats a timeout as retryable', async () => {
      gemini.embedContent
        .mockImplementationOnce(() => new Promise(() => undefined)) // hangs
        .mockResolvedValueOnce(embedOk(1));

      await expect(
        gemini.embedTexts(['a'], 'RETRIEVAL_DOCUMENT'),
      ).resolves.toHaveLength(1);
      expect(gemini.embedContent).toHaveBeenCalledTimes(2);
    });
  });

  describe('embedTexts', () => {
    it('batches up to 100 texts per request', async () => {
      gemini.embedContent.mockImplementation(
        ({ contents }: { contents: string[] }) =>
          Promise.resolve(embedOk(contents.length)),
      );
      const texts = Array.from(
        { length: EMBED_BATCH_SIZE + 1 },
        (_, i) => `t${i}`,
      );

      const out = await gemini.embedTexts(texts, 'RETRIEVAL_QUERY');

      expect(out).toHaveLength(EMBED_BATCH_SIZE + 1);
      expect(gemini.embedContent).toHaveBeenCalledTimes(2);
      expect(gemini.embedContent.mock.calls[0][0]).toMatchObject({
        model: 'embed-model',
        config: { taskType: 'RETRIEVAL_QUERY', outputDimensionality: 4 },
      });
    });

    it('rejects a response with the wrong dimensions', async () => {
      gemini.embedContent.mockResolvedValue({ embeddings: [{ values: [1] }] });
      await expect(
        gemini.embedTexts(['a'], 'RETRIEVAL_DOCUMENT'),
      ).rejects.toBeInstanceOf(GeminiError);
    });
  });

  describe('generate', () => {
    it('generateText returns the reply text', async () => {
      gemini.generateContent.mockResolvedValue({ text: 'hello' });
      await expect(
        gemini.generateText({ system: 's', contents: 'hi' }),
      ).resolves.toBe('hello');
      expect(gemini.generateContent.mock.calls[0][0]).toMatchObject({
        model: 'chat-model',
        config: { systemInstruction: 's' },
      });
    });

    it('generateJson parses and validates with zod', async () => {
      gemini.generateContent.mockResolvedValue({ text: '{"intent":"order"}' });
      await expect(
        gemini.generateJson({
          system: 's',
          contents: [{ role: 'user', text: 'hi' }],
          responseSchema: { type: 'object' },
          zodSchema: z.object({ intent: z.string() }),
        }),
      ).resolves.toEqual({ intent: 'order' });
    });

    it('generateJson rejects JSON failing the zod schema, without retrying', async () => {
      gemini.generateContent.mockResolvedValue({ text: '{"intent":1}' });
      await expect(
        gemini.generateJson({
          system: 's',
          contents: 'hi',
          responseSchema: { type: 'object' },
          zodSchema: z.object({ intent: z.string() }),
        }),
      ).rejects.toBeInstanceOf(GeminiError);
      expect(gemini.generateContent).toHaveBeenCalledTimes(1);
    });
  });

  it('fails clearly without an API key', async () => {
    const noKey = new GeminiService({
      ...config,
      geminiApiKey: undefined,
    } as AppConfigService);
    await expect(
      noKey.generateText({ system: 's', contents: 'x' }),
    ).rejects.toThrow(/GEMINI_API_KEY/);
  });

  it('describeImage is not implemented yet', async () => {
    await expect(gemini.describeImage()).rejects.toThrow(/Part 9/);
  });
});
