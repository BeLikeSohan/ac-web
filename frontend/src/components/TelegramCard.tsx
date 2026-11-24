import { zodResolver } from '@hookform/resolvers/zod';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { telegramTokenSchema, type TelegramTokenValues } from '../lib/schemas';
import { ConfirmDialog } from './ConfirmDialog';
import { Field } from './Field';

interface Props {
  connected: boolean;
  /** Without the leading @. */
  botUsername?: string | null;
  connecting?: boolean;
  disconnecting?: boolean;
  onConnect: (botToken: string) => void;
  onDisconnect: () => void;
}

export function TelegramCard({ connected, botUsername, connecting, disconnecting, onConnect, onDisconnect }: Props) {
  const [confirming, setConfirming] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TelegramTokenValues>({ resolver: zodResolver(telegramTokenSchema) });

  return (
    <section className="card" aria-labelledby="telegram-heading">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600 dark:text-sky-700">
          <Send className="h-5 w-5" />
        </span>
        <div>
          <h2 id="telegram-heading" className="card-title">
            Telegram
          </h2>
          <p className="card-subtitle">Let customers chat with your shop’s bot on Telegram.</p>
        </div>
      </div>

      <div
        data-testid="telegram-status"
        className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 ${connected ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}
      >
        <div>
          <p className={`flex items-center gap-2 text-sm font-semibold ${connected ? 'text-emerald-800' : 'text-slate-700'}`}>
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-500 shadow-[0_0_0_3px] shadow-emerald-500/20' : 'bg-slate-400'}`} aria-hidden />
            {connected ? 'Connected' : 'Not connected'}
          </p>
          <p className="mt-0.5 text-sm text-slate-600">
            {connected
              ? botUsername
                ? `Customers can message @${botUsername}`
                : 'Your bot is answering customers on Telegram.'
              : 'Connect a Telegram bot so customers can chat with your shop.'}
          </p>
        </div>
        {connected && (
          <button className="btn-danger-outline" onClick={() => setConfirming(true)}>
            Disconnect
          </button>
        )}
      </div>

      {!connected && (
        <form onSubmit={handleSubmit((v) => onConnect(v.bot_token))} noValidate className="mt-5 space-y-4">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600 marker:text-slate-400">
            <li>Open Telegram and chat with @BotFather.</li>
            <li>
              Send <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">/newbot</code> and follow the steps to name your bot.
            </li>
            <li>Copy the token BotFather gives you and paste it below.</li>
          </ol>
          <Field label="Bot token" type="password" autoComplete="off" placeholder="123456789:ABC-DEF…" registration={register('bot_token')} error={errors.bot_token?.message} />
          <button type="submit" className="btn-primary" disabled={connecting}>
            {connecting ? 'Connecting…' : 'Connect Telegram'}
          </button>
        </form>
      )}

      <ConfirmDialog
        open={confirming}
        title="Disconnect Telegram?"
        confirmLabel="Disconnect"
        busy={disconnecting}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          onDisconnect();
          setConfirming(false);
        }}
      >
        <p>Your bot will stop answering customers on Telegram until you connect it again.</p>
      </ConfirmDialog>
    </section>
  );
}
