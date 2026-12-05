import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageCircle, Send } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Field } from '../../components/Field';
import { useToast } from '../../context/ToastContext';
import { api } from '../../lib/api';
import { telegramTokenSchema, type TelegramTokenValues } from '../../lib/schemas';
import type { Store } from '../../lib/types';

type Channel = 'telegram' | 'whatsapp';

/** Step 3: connect a chat channel. Telegram works today; WhatsApp is not built yet. Skippable. */
export function ChannelStep({ store, onNext }: { store: Store; onNext: () => void }) {
  const [channel, setChannel] = useState<Channel>('telegram');
  const connected = store.telegram_connected;

  return (
    <div>
      <div role="radiogroup" aria-label="Channel" className="grid gap-3 sm:grid-cols-2">
        <ChannelOption
          selected={channel === 'telegram'}
          onSelect={() => setChannel('telegram')}
          icon={<Send className="h-5 w-5" />}
          iconClass="bg-sky-100 text-sky-600 dark:text-sky-700"
          title="Telegram"
          note={connected ? 'Connected' : 'Free, ready in 2 minutes'}
        />
        <ChannelOption
          selected={channel === 'whatsapp'}
          onSelect={() => setChannel('whatsapp')}
          icon={<MessageCircle className="h-5 w-5" />}
          iconClass="bg-emerald-100 text-emerald-600 dark:text-emerald-700"
          title="WhatsApp"
          note="Coming soon"
        />
      </div>

      <div className="mt-5">
        {channel === 'telegram' ? (
          connected ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {store.telegram_bot_username ? `Customers can now message @${store.telegram_bot_username}` : 'Your Telegram bot is connected.'}
            </div>
          ) : (
            <TelegramForm store={store} />
          )
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            WhatsApp support is on the way. Connect Telegram for now; you can add WhatsApp from Settings once it’s available.
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-5">
        <p className="text-sm text-slate-500">You can connect channels later in Settings.</p>
        <button type="button" className={connected ? 'btn-primary' : 'btn-secondary'} onClick={onNext}>
          {connected ? 'Continue' : 'Skip for now'}
        </button>
      </div>
    </div>
  );
}

function ChannelOption(props: {
  selected: boolean;
  onSelect: () => void;
  icon: React.ReactNode;
  iconClass: string;
  title: string;
  note: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      onClick={props.onSelect}
      className={`flex items-center gap-3 rounded-lg border p-4 text-left transition-colors ${
        props.selected ? 'border-brand-500 ring-4 ring-brand-500/15' : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${props.iconClass}`}>{props.icon}</span>
      <span>
        <span className="block text-sm font-semibold text-slate-900">{props.title}</span>
        <span className="block text-xs text-slate-500">{props.note}</span>
      </span>
    </button>
  );
}

function TelegramForm({ store }: { store: Store }) {
  const toast = useToast();
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TelegramTokenValues>({ resolver: zodResolver(telegramTokenSchema) });

  const connect = useMutation({
    mutationFn: (bot_token: string) => api<Store>(`/api/stores/${store.id}/telegram`, { method: 'POST', body: { bot_token } }),
    onSuccess: (updated) => {
      qc.setQueryData<Store[]>(['stores'], (old) =>
        old?.map((s) => (s.id === updated.id ? { ...s, ...updated, telegram_connected: true } : s)),
      );
      toast.success('Telegram connected');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <form onSubmit={handleSubmit((v) => connect.mutate(v.bot_token))} noValidate className="space-y-4">
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600 marker:text-slate-400">
        <li>Open Telegram and chat with @BotFather.</li>
        <li>
          Send <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">/newbot</code> and follow the steps to name your bot.
        </li>
        <li>Copy the token BotFather gives you and paste it below.</li>
      </ol>
      <Field
        label="Bot token"
        type="password"
        autoComplete="off"
        placeholder="123456789:ABC-DEF…"
        registration={register('bot_token')}
        error={errors.bot_token?.message}
      />
      <button type="submit" className="btn-primary" disabled={connect.isPending}>
        {connect.isPending ? 'Connecting…' : 'Connect Telegram'}
      </button>
    </form>
  );
}
