import type { ChatMessage } from '../lib/types';

const time = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Customer bubbles on the left, bot bubbles on the right. */
export function Transcript({ messages, showDetails }: { messages: ChatMessage[]; showDetails: boolean }) {
  return (
    <ol className="space-y-3" aria-label="Conversation transcript">
      {messages.map((m) => {
        const bot = m.role === 'assistant';
        const meta = m.metadata;
        return (
          <li key={m.id} data-role={m.role} className={`flex flex-col ${bot ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 ${bot ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-900'}`}>{m.content}</div>
            <time dateTime={m.created_at} className="mt-1 text-xs text-slate-500">
              {bot ? 'Bot' : 'Customer'} · {time(m.created_at)}
            </time>
            {bot && showDetails && meta && (
              <div data-testid="ai-details" className="mt-1 max-w-[80%] rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-600">
                <p>
                  Intent: <b>{meta.intent ?? '—'}</b>
                  {meta.timings && (
                    <>
                      {' '}
                      · Response time: <b>{meta.timings.totalMs} ms</b>
                    </>
                  )}
                </p>
                {meta.retrieved.length > 0 ? (
                  <ul className="mt-1">
                    {meta.retrieved.map((r) => (
                      <li key={r.id}>
                        {r.name ?? 'Unknown product'} — {r.similarity === null ? 'carried over' : `similarity ${r.similarity.toFixed(2)}`}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1">No products retrieved</p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
