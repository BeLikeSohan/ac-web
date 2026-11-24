import { NestFactory } from '@nestjs/core';
import { GeminiService } from '../ai/gemini.service';
import { AppModule } from '../app.module';

/** npm run ai:smoke — one real embed + one real generate call, to check GEMINI_API_KEY. */
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  try {
    const gemini = app.get(GeminiService);

    let t = Date.now();
    const [vector] = await gemini.embedTexts(
      ['white cotton panjabi / সাদা পাঞ্জাবি'],
      'RETRIEVAL_QUERY',
    );
    console.log(`embed:    ${vector.length} dims, ${Date.now() - t} ms`);

    t = Date.now();
    const reply = await gemini.generateText({
      system: 'You are a terse assistant.',
      contents: 'Reply with the single word: ok',
    });
    console.log(`generate: "${reply.trim()}", ${Date.now() - t} ms`);
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
