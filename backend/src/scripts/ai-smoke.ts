import { NestFactory } from '@nestjs/core';
import { OpenAiService } from '../ai/openai.service';
import { AppModule } from '../app.module';

/** npm run ai:smoke — one real embed + one real generate call, to check OPENAI_API_KEY. */
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  try {
    const openai = app.get(OpenAiService);

    let t = Date.now();
    const [vector] = await openai.embedTexts([
      'white cotton panjabi / সাদা পাঞ্জাবি',
    ]);
    console.log(`embed:    ${vector.length} dims, ${Date.now() - t} ms`);

    t = Date.now();
    const reply = await openai.generateText({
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
