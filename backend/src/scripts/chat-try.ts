import { ChatService } from '../core/chat.service';
import { bootstrap, parseArgs } from './search-common';

/**
 * npm run chat:try -- "message" [--session=abc] [--store=slug]
 * Runs the chat pipeline for the demo store with the real OpenAI API.
 * Reuse the same --session to continue a conversation.
 */
async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  // `--session abc` (space-separated) is accepted too: parseArgs sees "abc" as positional.
  const args = [...positional];
  let session: string | undefined = flags.session;
  if (session === 'true') session = args.shift();
  const text = args.join(' ').trim();
  if (!text) {
    throw new Error(
      'Usage: npm run chat:try -- "message" [--session=abc] [--store=slug]',
    );
  }
  const { app, storeId } = await bootstrap(flags.store);
  try {
    const reply = await app.get(ChatService).handleIncomingMessage({
      storeId,
      channel: 'playground',
      channelUserId: session ?? 'chat-try',
      text,
      receivedAt: new Date(),
    });
    console.log(`\n${reply.text}\n`);
    if (reply.debug) {
      for (const r of reply.debug.retrieved) {
        const sim = r.similarity === null ? 'carried' : r.similarity.toFixed(3);
        console.log(`  ${sim.padEnd(8)} ${r.name}`);
      }
      const t = reply.debug.timings;
      console.log(
        `timings: retrieval ${t.retrievalMs} ms, llm ${t.llmMs} ms, total ${t.totalMs} ms`,
      );
    }
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
