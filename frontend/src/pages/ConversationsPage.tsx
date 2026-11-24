import { MessageCircle, MessagesSquare } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { EmptyState, PageHeader } from '../components/Brand';
import { Spinner } from '../components/Spinner';
import { Transcript } from '../components/Transcript';
import { useStore } from '../context/StoreContext';
import { useConversations, useTranscript } from '../hooks/useConversations';
import type { Channel } from '../lib/types';

const CHANNELS: { value: '' | Channel; label: string }[] = [
  { value: '', label: 'All channels' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'playground', label: 'Playground' },
  { value: 'messenger', label: 'Messenger' },
  { value: 'whatsapp', label: 'WhatsApp' },
];

const AVATAR_TONES = ['bg-brand-100 text-brand-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800', 'bg-sky-100 text-sky-700', 'bg-violet-100 text-violet-700'];

/** Initials on a color picked from the name, so each customer keeps the same color. */
function Avatar({ name }: { name: string }) {
  const tone = AVATAR_TONES[[...name].reduce((n, ch) => n + ch.charCodeAt(0), 0) % AVATAR_TONES.length];
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${tone}`}>
      {letters}
    </span>
  );
}

export function ConversationsPage() {
  const { store } = useStore();
  if (!store) return null;
  return <ConversationsView key={store.id} storeId={store.id} />;
}

function ConversationsView({ storeId }: { storeId: string }) {
  const [params, setParams] = useSearchParams();
  const [channel, setChannel] = useState<'' | Channel>('');
  const [showDetails, setShowDetails] = useState(false);
  const list = useConversations(storeId, channel);
  const selected = params.get('c');
  const transcript = useTranscript(storeId, selected);
  const current = list.data?.items.find((c) => c.id === selected);

  return (
    <div>
      <PageHeader
        title="Conversations"
        description="Every chat between your customers and the bot."
        actions={
          <label className="btn-secondary cursor-pointer">
            <input type="checkbox" className="h-4 w-4" checked={showDetails} onChange={(e) => setShowDetails(e.target.checked)} />
            Show AI details
          </label>
        }
      />

      <div className="mt-6 grid gap-4 md:grid-cols-[22rem_1fr]">
        <section className="card flex h-[70vh] flex-col overflow-hidden !p-0" aria-label="Conversation list">
          <div className="border-b border-slate-200 p-3">
            <label htmlFor="conv-channel" className="sr-only">
              Channel
            </label>
            <select id="conv-channel" className="input" value={channel} onChange={(e) => setChannel(e.target.value as '' | Channel)}>
              {CHANNELS.map((c) => (
                <option key={c.label} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {list.isLoading ? (
              <Spinner label="Loading conversations…" />
            ) : list.error ? (
              <p className="p-4 text-sm text-red-600" role="alert">
                {list.error.message}
              </p>
            ) : !list.data || list.data.items.length === 0 ? (
              <EmptyState icon={MessagesSquare} title="No conversations yet." />
            ) : (
              <ul className="space-y-0.5 p-2">
                {list.data.items.map((c) => {
                  const name = c.customer.display_name ?? `Customer ${c.customer.channel_user_id.slice(0, 8)}`;
                  const active = c.id === selected;
                  return (
                    <li key={c.id}>
                      <button
                        onClick={() => setParams({ c: c.id })}
                        aria-current={active}
                        className={`flex w-full gap-3 rounded-lg p-2.5 text-left transition-colors ${active ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'hover:bg-slate-50 dark:hover:bg-slate-100'}`}
                      >
                        <Avatar name={name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">{name}</span>
                            <span className="shrink-0 text-[11px] text-slate-400">
                              {new Date(c.last_message_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                          </div>
                          <p className="truncate text-sm text-slate-500">{c.last_message ?? 'No messages'}</p>
                          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span className="rounded bg-slate-100 px-1.5 py-px font-medium capitalize text-slate-600">{c.channel}</span>
                            {c.message_count} message{c.message_count === 1 ? '' : 's'} · {c.state.replace('_', ' ')}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="card flex h-[70vh] flex-col overflow-hidden !p-0" aria-label="Transcript">
          {!selected ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState icon={MessageCircle} title="Select a conversation to read it." />
            </div>
          ) : transcript.isLoading ? (
            <Spinner label="Loading messages…" />
          ) : transcript.error ? (
            <p className="p-6 text-sm text-red-600" role="alert">
              {transcript.error.message}
            </p>
          ) : (
            <>
              {current && (
                <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
                  <Avatar name={current.customer.display_name ?? 'Customer'} />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">{current.customer.display_name ?? 'Customer'}</h2>
                    <p className="text-xs capitalize text-slate-500">
                      {current.channel} · {current.state.replace('_', ' ')}
                    </p>
                  </div>
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/50 p-5">
                <Transcript messages={transcript.data?.items ?? []} showDetails={showDetails} />
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
