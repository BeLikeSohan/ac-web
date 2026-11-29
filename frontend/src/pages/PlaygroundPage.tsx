import { Activity, Bot, ClipboardList, History, Loader2, RotateCcw, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LogoMark, PageHeader } from '../components/Brand';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { loadPlaygroundConversation, usePlaygroundChat, usePlaygroundSessions } from '../hooks/useConversations';
import type { ChatMessage, ConversationSummary, OrderDraft, PlaygroundDebug, ReplyImage } from '../lib/types';

interface Line {
  id: number;
  role: 'customer' | 'assistant';
  text: string;
  /** Product photos the bot sent with this reply. */
  images?: ReplyImage[];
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

  const [resuming, setResuming] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // Keep the newest message in view (after sending, and after resuming a long conversation).
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, chat.isPending]);

  /** Loads a past conversation; new messages then continue it (same session id). */
  const resume = async (c: ConversationSummary) => {
    if (chat.isPending || resuming) return;
    setResuming(c.id);
    try {
      const { messages, draft: d } = await loadPlaygroundConversation(storeId, c.id, c.customer.channel_user_id);
      setSessionId(c.customer.channel_user_id);
      setLines(messages.map((m, i) => ({ id: i, role: m.role, text: m.content, images: m.metadata?.images ?? [] })));
      setDebug(lastDebug(messages));
      setDraft(d);
      setText('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load the conversation');
    } finally {
      setResuming(null);
    }
  };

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
          setLines((l) => [...l, { id: l.length, role: 'assistant', text: r.reply, images: r.images ?? [] }]);
          setDebug(r.debug);
          setDraft(r.draft);
        },
        onError: (err) => toast.error(err.message),
      },
    );
  };

  return (
    <div>
      <PageHeader
        title="Playground"
        description="Chat with your bot the way a customer would. Nothing here reaches real customers."
        actions={
          <button className="btn-secondary" onClick={reset}>
            <RotateCcw className="h-4 w-4" /> New conversation
          </button>
        }
      />

      <div className="mt-6 grid gap-4 lg:grid-cols-[15rem_1fr] xl:grid-cols-[15rem_1fr_20rem]">
        <SessionHistory storeId={storeId} activeSessionId={sessionId} resumingId={resuming} onSelect={resume} />

        <section className="card flex h-[68vh] flex-col overflow-hidden !p-0" aria-label="Chat">
          <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
            <LogoMark className="h-9 w-9" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Your shop bot</p>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Test session
              </p>
            </div>
          </div>
          <ol ref={listRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50/50 p-5" aria-label="Messages">
            {lines.length === 0 && (
              <li className="flex h-full flex-col items-center justify-center text-center">
                <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/50 dark:text-brand-700">
                  <Bot className="h-6 w-6" />
                </span>
                <p className="text-sm font-medium text-slate-900">Say hello to your bot to start.</p>
                <p className="mt-1 text-sm text-slate-500">Try “blue panjabi ache?” or ask about a price.</p>
              </li>
            )}
            {lines.map((l) => (
              <li key={l.id} data-role={l.role} className={`flex animate-rise-in flex-col ${l.role === 'assistant' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[80%] whitespace-pre-wrap px-4 py-2.5 text-sm leading-relaxed ${
                    l.role === 'assistant'
                      ? 'rounded-2xl rounded-br-md bg-brand-600 text-white shadow-sm shadow-brand-600/20'
                      : 'rounded-2xl rounded-bl-md border border-slate-200 bg-surface text-slate-900'
                  }`}
                >
                  {l.text}
                </div>
                {l.images && l.images.length > 0 && (
                  <ul className="mt-1.5 flex max-w-[80%] flex-wrap justify-end gap-2" aria-label="Product photos">
                    {l.images.map((img) => (
                      <li key={img.product_id} className="w-28 overflow-hidden rounded-xl bg-surface ring-1 ring-slate-200">
                        <img src={img.url} alt={img.product_name} className="aspect-square w-full object-cover" loading="lazy" />
                        <p className="truncate px-2 py-1 text-[11px] text-slate-600" title={img.product_name}>
                          {img.product_name}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {chat.isPending && (
              <li className="flex justify-end" aria-label="Bot is typing…">
                <span className="flex gap-1 rounded-2xl rounded-br-md bg-brand-100 px-4 py-3">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand-500" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </span>
              </li>
            )}
          </ol>
          <form onSubmit={send} className="flex gap-2 border-t border-slate-200 bg-surface p-3">
            <label htmlFor="pg-input" className="sr-only">
              Message
            </label>
            <input id="pg-input" className="input" placeholder="Type a message" value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="btn-primary" disabled={!text.trim() || chat.isPending}>
              <Send className="h-4 w-4" /> Send
            </button>
          </form>
        </section>

        <aside className="space-y-4 lg:col-span-2 xl:col-span-1" aria-label="Debug panel">
          <div className="card !p-5">
            <h2 className="flex items-center gap-2 card-title">
              <Activity className="h-4 w-4 text-slate-400" /> Debug
            </h2>
            {!debug ? (
              <p className="mt-2 text-sm text-slate-500">Send a message to see what the bot retrieved.</p>
            ) : (
              <div className="mt-4 space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Intent</span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-800">{debug.intent ?? '—'}</span>
                </div>
                <div>
                  <p className="mb-1.5 text-slate-500">Retrieved products</p>
                  {debug.retrieved.length === 0 ? (
                    <p className="text-slate-400">None</p>
                  ) : (
                    <ul className="space-y-1">
                      {debug.retrieved.map((r) => (
                        <li key={r.id} className="rounded-md bg-slate-50 px-2 py-1 text-slate-700 ring-1 ring-inset ring-slate-100">
                          {r.name} — {r.similarity === null ? 'carried over' : r.similarity.toFixed(2)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">
                  Timings: retrieval {debug.timings.retrievalMs} ms · LLM {debug.timings.llmMs} ms · total {debug.timings.totalMs} ms
                </p>
              </div>
            )}
          </div>
          {draft && (
            <div className="card animate-rise-in !p-5" data-testid="order-draft">
              <h2 className="flex items-center gap-2 card-title">
                <ClipboardList className="h-4 w-4 text-slate-400" /> Order draft
              </h2>
              <p className="mt-1 text-xs capitalize text-slate-500">Stage: {draft.state.replace('_', ' ')}</p>
              <dl className="mt-3 space-y-1.5 text-sm">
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
                      <dd className="text-right font-medium text-slate-900">{v}</dd>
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

/** Debug info of the most recent bot reply in a saved transcript. */
function lastDebug(messages: ChatMessage[]): PlaygroundDebug | null {
  const meta = [...messages].reverse().find((m) => m.role === 'assistant' && m.metadata?.timings)?.metadata;
  if (!meta?.timings) return null;
  return {
    retrieved: meta.retrieved,
    timings: meta.timings,
    intent: meta.intent ?? undefined,
    state: meta.state ?? undefined,
  };
}

function SessionHistory({
  storeId,
  activeSessionId,
  resumingId,
  onSelect,
}: {
  storeId: string;
  activeSessionId: string;
  resumingId: string | null;
  onSelect: (c: ConversationSummary) => void;
}) {
  const sessions = usePlaygroundSessions(storeId);
  const items = sessions.data?.items ?? [];
  return (
    <section className="card flex max-h-64 flex-col overflow-hidden !p-0 lg:max-h-[68vh]" aria-label="Conversation history">
      <h2 className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 card-title">
        <History className="h-4 w-4 text-slate-400" /> History
      </h2>
      <div className="flex-1 overflow-y-auto">
        {sessions.isLoading ? (
          <p className="px-4 py-3 text-sm text-slate-500">Loading…</p>
        ) : sessions.isError ? (
          <p className="px-4 py-3 text-sm text-red-600">Could not load history.</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-500">No past conversations yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((c) => {
              const active = c.customer.channel_user_id === activeSessionId;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(c)}
                    aria-current={active ? 'true' : undefined}
                    className={`w-full px-4 py-2.5 text-left transition-colors ${active ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'hover:bg-slate-50 dark:hover:bg-slate-100'}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">{formatWhen(c.last_message_at)}</span>
                      {resumingId === c.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                      ) : (
                        <span className="text-[11px] text-slate-400">{c.message_count} msgs</span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-slate-800">{c.last_message ?? '(no messages)'}</span>
                    {c.state !== 'browsing' && (
                      <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium capitalize text-amber-800">
                        {c.state.replace('_', ' ')}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
