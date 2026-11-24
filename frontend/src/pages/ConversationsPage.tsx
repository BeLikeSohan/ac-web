import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Conversations</h1>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" className="h-5 w-5" checked={showDetails} onChange={(e) => setShowDetails(e.target.checked)} />
          Show AI details
        </label>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-[22rem_1fr]">
        <section className="card flex max-h-[70vh] flex-col !p-0" aria-label="Conversation list">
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
              <p className="p-4 text-red-600" role="alert">
                {list.error.message}
              </p>
            ) : !list.data || list.data.items.length === 0 ? (
              <p className="p-6 text-center text-slate-600">No conversations yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {list.data.items.map((c) => (
                  <li key={c.id}>
                    <button
                      onClick={() => setParams({ c: c.id })}
                      aria-current={c.id === selected}
                      className={`block w-full p-3 text-left hover:bg-slate-50 ${c.id === selected ? 'bg-brand-50' : ''}`}
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{c.customer.display_name ?? `Customer ${c.customer.channel_user_id.slice(0, 8)}`}</span>
                        <span className="text-xs text-slate-500">{new Date(c.last_message_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                      </div>
                      <p className="truncate text-sm text-slate-600">{c.last_message ?? 'No messages'}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {c.channel} · {c.message_count} message{c.message_count === 1 ? '' : 's'} · {c.state.replace('_', ' ')}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card max-h-[70vh] overflow-y-auto" aria-label="Transcript">
          {!selected ? (
            <p className="py-10 text-center text-slate-600">Select a conversation to read it.</p>
          ) : transcript.isLoading ? (
            <Spinner label="Loading messages…" />
          ) : transcript.error ? (
            <p className="text-red-600" role="alert">
              {transcript.error.message}
            </p>
          ) : (
            <>
              {current && <h2 className="mb-4 font-semibold">{current.customer.display_name ?? 'Customer'}</h2>}
              <Transcript messages={transcript.data?.items ?? []} showDetails={showDetails} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
