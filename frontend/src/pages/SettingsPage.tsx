import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { PageHeader } from '../components/Brand';
import { Field } from '../components/Field';
import { TelegramCard } from '../components/TelegramCard';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { api } from '../lib/api';
import { storeSettingsSchema, type StoreSettingsValues } from '../lib/schemas';
import type { Store } from '../lib/types';

const PERSONA_EXAMPLE =
  'You are Rina from Rina Boutique. Be warm and brief. Reply in the same language as the customer (English, Bangla or Banglish). Never promise delivery dates.';

export function SettingsPage() {
  const { store } = useStore();
  if (!store) return null;
  // Keyed so the forms reset when the merchant switches store.
  return (
    <div key={store.id} className="max-w-3xl space-y-6">
      <PageHeader title="Settings" description="Your store details, bot personality and connected channels." />
      <StoreDetailsForm store={store} />
      <TelegramSection store={store} />
    </div>
  );
}

/** Replace the saved store in the cached list so the whole app sees the change. */
function useStoreCache() {
  const qc = useQueryClient();
  return (updated: Store) => {
    qc.setQueryData<Store[]>(['stores'], (old) => old?.map((s) => (s.id === updated.id ? { ...s, ...updated } : s)));
    return qc.invalidateQueries({ queryKey: ['stores'] });
  };
}

function StoreDetailsForm({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<StoreSettingsValues>({
    resolver: zodResolver(storeSettingsSchema),
    defaultValues: { name: store.name, currency: store.currency, bot_persona: store.bot_persona ?? '' },
  });

  const save = useMutation({
    mutationFn: (v: StoreSettingsValues) =>
      api<Store>(`/api/stores/${store.id}`, { method: 'PATCH', body: { name: v.name, currency: v.currency, bot_persona: v.bot_persona || null } }),
    onSuccess: (updated) => {
      void cache(updated);
      toast.success('Store details saved');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="card !p-0">
      <div className="border-b border-slate-200 px-6 py-4">
        <h2 className="card-title">Store details</h2>
        <p className="card-subtitle">How your shop appears and how the bot talks to customers.</p>
      </div>
      <div className="space-y-5 p-6">
      <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
        <Field label="Store name" registration={register('name')} error={errors.name?.message} />
        <Field label="Currency" maxLength={3} placeholder="BDT" className="uppercase" registration={register('currency')} error={errors.currency?.message} />
      </div>
      <div>
        <label htmlFor="bot_persona" className="label">
          Bot persona
        </label>
        <textarea id="bot_persona" rows={5} className="input resize-y py-2.5 leading-relaxed" placeholder={PERSONA_EXAMPLE} {...register('bot_persona')} />
        <p className="helper">Tell the bot how to sound. It can only mention products and prices from your catalog.</p>
        {errors.bot_persona && <p className="field-error">{errors.bot_persona.message}</p>}
      </div>
      </div>
      <div className="flex items-center justify-end gap-3 rounded-b-xl border-t border-slate-200 bg-slate-50/60 px-6 py-3">
        {isDirty && <span className="text-sm text-slate-500">Unsaved changes</span>}
        <button type="submit" className="btn-primary" disabled={save.isPending || !isDirty}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

/**
 * NOTE: the Telegram endpoints below do not exist in the backend yet (the Telegram
 * channel is a later part). This is the contract the UI expects:
 *   POST   /api/stores/:id/telegram  { bot_token }  -> Store (telegram_connected, telegram_bot_username)
 *   DELETE /api/stores/:id/telegram                 -> Store, or 204
 */
function TelegramSection({ store }: { store: Store }) {
  const toast = useToast();
  const cache = useStoreCache();
  const qc = useQueryClient();

  const connect = useMutation({
    mutationFn: (bot_token: string) => api<Store>(`/api/stores/${store.id}/telegram`, { method: 'POST', body: { bot_token } }),
    onSuccess: (updated) => {
      void cache({ ...updated, telegram_connected: true });
      toast.success('Telegram connected');
    },
    onError: (e) => toast.error(e.message),
  });

  const disconnect = useMutation({
    mutationFn: () => api<Store | null>(`/api/stores/${store.id}/telegram`, { method: 'DELETE' }),
    onSuccess: () => {
      void cache({ ...store, telegram_connected: false, telegram_bot_username: null });
      void qc.invalidateQueries({ queryKey: ['stores'] });
      toast.success('Telegram disconnected');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <TelegramCard
      connected={store.telegram_connected}
      botUsername={store.telegram_bot_username}
      connecting={connect.isPending}
      disconnecting={disconnect.isPending}
      onConnect={(t) => connect.mutate(t)}
      onDisconnect={() => disconnect.mutate()}
    />
  );
}
