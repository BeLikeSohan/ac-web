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
      <h2 id="telegram-heading" className="flex items-center gap-2 text-lg font-bold">
        <Send className="h-5 w-5 text-brand-600" /> Telegram
      </h2>

      <div
        data-testid="telegram-status"
        className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 ${connected ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}
      >
        <div>
          <p className={`font-semibold ${connected ? 'text-emerald-800' : 'text-slate-700'}`}>{connected ? 'Connected' : 'Not connected'}</p>
          <p className="text-sm text-slate-600">
            {connected
              ? botUsername
                ? `Customers can message @${botUsername}`
                : 'Your bot is answering customers on Telegram.'
              : 'Connect a Telegram bot so customers can chat with your shop.'}
          </p>
        </div>
        {connected && (
          <button className="btn-ghost border border-red-300 text-red-700" onClick={() => setConfirming(true)}>
            Disconnect
          </button>
        )}
      </div>

      {!connected && (
        <form onSubmit={handleSubmit((v) => onConnect(v.bot_token))} noValidate className="mt-5 space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Open Telegram and chat with @BotFather.</li>
            <li>
              Send <code className="rounded bg-slate-100 px-1">/newbot</code> and follow the steps to name your bot.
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
