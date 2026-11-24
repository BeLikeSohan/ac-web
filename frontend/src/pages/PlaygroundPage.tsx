import { RotateCcw, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { usePlaygroundChat } from '../hooks/useConversations';
import type { OrderDraft, PlaygroundDebug } from '../lib/types';

interface Line {
  id: number;
  role: 'customer' | 'assistant';
  text: string;
}

/** Backend session ids allow letters, digits, _ and -. */
export const newSessionId = () => `pg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function PlaygroundPage() {
  const { store } = useStore();
  if (!store) return null;
  return <PlaygroundView key={store.id} storeId={store.id} />;
}

function PlaygroundView({ storeId }: { storeId: string }) {
  const toast = useToast();
  const chat = usePlaygroundChat(storeId);
  const [sessionId, setSessionId] = useState(newSessionId);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [debug, setDebug] = useState<PlaygroundDebug | null>(null);
  const [draft, setDraft] = useState<OrderDraft | null>(null);

  const reset = () => {
    setSessionId(newSessionId());
    setLines([]);
    setDebug(null);
    setDraft(null);
    setText('');
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || chat.isPending) return;
    setText('');
    setLines((l) => [...l, { id: l.length, role: 'customer', text: msg }]);
    chat.mutate(
      { sessionId, text: msg },
      {
        onSuccess: (r) => {
          setLines((l) => [...l, { id: l.length, role: 'assistant', text: r.reply }]);
          setDebug(r.debug);
          setDraft(r.draft);
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Playground</h1>
        <button className="btn-ghost border border-slate-300" onClick={reset}>
          <RotateCcw className="h-5 w-5" /> New session
        </button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <section className="card flex h-[65vh] flex-col !p-0" aria-label="Chat">
          <ol className="flex-1 space-y-3 overflow-y-auto p-4" aria-label="Messages">
            {lines.length === 0 && <li className="py-10 text-center text-slate-500">Say hello to your bot to start.</li>}
            {lines.map((l) => (
              <li key={l.id} data-role={l.role} className={`flex ${l.role === 'assistant' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 ${l.role === 'assistant' ? 'bg-brand-600 text-white' : 'bg-slate-100'}`}>{l.text}</div>
              </li>
            ))}
            {chat.isPending && <li className="text-sm text-slate-500">Bot is typing…</li>}
          </ol>
          <form onSubmit={send} className="flex gap-2 border-t border-slate-200 p-3">
            <label htmlFor="pg-input" className="sr-only">
              Message
            </label>
            <input id="pg-input" className="input" placeholder="Type a message" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn-primary" disabled={!text.trim() || chat.isPending}>
              <Send className="h-5 w-5" /> Send
            </button>
          </form>
        </section>

        <aside className="space-y-4" aria-label="Debug panel">
          <div className="card">
            <h2 className="font-semibold">Debug</h2>
            {!debug ? (
              <p className="mt-2 text-sm text-slate-500">Send a message to see what the bot retrieved.</p>
            ) : (
              <div className="mt-2 space-y-2 text-sm">
                <p>
                  Intent: <b>{debug.intent ?? '—'}</b>
                </p>
                <div>
                  <p className="font-medium">Retrieved products</p>
                  {debug.retrieved.length === 0 ? (
                    <p className="text-slate-500">None</p>
                  ) : (
                    <ul>
                      {debug.retrieved.map((r) => (
                        <li key={r.id}>
                          {r.name} — {r.similarity === null ? 'carried over' : r.similarity.toFixed(2)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <p>
                  Timings: retrieval {debug.timings.retrievalMs} ms · LLM {debug.timings.llmMs} ms · total {debug.timings.totalMs} ms
                </p>
              </div>
            )}
          </div>
          {draft && (
            <div className="card" data-testid="order-draft">
              <h2 className="font-semibold">Order draft</h2>
              <p className="text-sm text-slate-500">Stage: {draft.state.replace('_', ' ')}</p>
              <dl className="mt-2 space-y-1 text-sm">
                {(
                  [
                    ['Product', draft.product_name],
                    ['Quantity', draft.quantity],
                    ['Size', draft.size],
                    ['Color', draft.color],
                    ['Name', draft.customer_name],
                    ['Phone', draft.phone],
                    ['Address', draft.address],
                  ] as const
                )
                  .filter(([, v]) => v !== null && v !== '')
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3">
                      <dt className="text-slate-500">{k}</dt>
                      <dd className="text-right">{v}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
